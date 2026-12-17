import "server-only";

import { readFileSync } from "node:fs";
import {
  ECO_AUDIT_EXPIRE_SECONDS,
  ECO_SITE_ID,
  normalizePemMaterial,
} from "./protocol.mjs";

export type EcoTransferConfig = {
  enabled: boolean;
  configured: boolean;
  hubBaseUrl: string;
  jianlianKeyId: string;
  jianlianPrivateKeyPem: string;
  hubPublicKeyPem: string;
  auditExpireSeconds: number;
  missing: string[];
};

function readPemFromEnv(inlineEnvKey: string, fileEnvKey: string): string {
  const inline = String(process.env[inlineEnvKey] ?? "").trim();
  if (inline) return normalizePemMaterial(inline);
  const filePath = String(process.env[fileEnvKey] ?? "").trim();
  if (!filePath) return "";
  try {
    return normalizePemMaterial(readFileSync(filePath, "utf8"));
  } catch {
    return "";
  }
}

function parseHubBaseUrl(): string {
  const raw = String(
    process.env.XILU_ECO_HUB_BASE_URL || process.env.XILU_ECO_HUB_URL || "http://127.0.0.1:7010",
  ).trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.origin;
  } catch {
    return "";
  }
}

export function getEcoTransferConfig(): EcoTransferConfig {
  const enabled = String(process.env.XILU_ECO_TRANSFER_ENABLED ?? "").trim().toLowerCase() === "true";
  const hubBaseUrl = parseHubBaseUrl();
  const jianlianKeyId = String(process.env.XILU_ECO_JIANLIAN_KEY_ID ?? `${ECO_SITE_ID}-v1`).trim() || `${ECO_SITE_ID}-v1`;
  const jianlianPrivateKeyPem = readPemFromEnv(
    "XILU_ECO_JIANLIAN_PRIVATE_KEY",
    "XILU_ECO_JIANLIAN_PRIVATE_KEY_FILE",
  );
  const hubPublicKeyPem = readPemFromEnv(
    "XILU_ECO_HUB_PUBLIC_KEY",
    "XILU_ECO_HUB_PUBLIC_KEY_FILE",
  );

  const rawExpire = Number(process.env.XILU_ECO_AUDIT_TTL_SECONDS ?? ECO_AUDIT_EXPIRE_SECONDS);
  const auditExpireSeconds =
    Number.isSafeInteger(rawExpire) && rawExpire >= 300 && rawExpire <= 7 * 86400
      ? rawExpire
      : ECO_AUDIT_EXPIRE_SECONDS;

  const missing: string[] = [];
  if (!hubBaseUrl) missing.push("XILU_ECO_HUB_BASE_URL");
  if (!jianlianPrivateKeyPem) missing.push("XILU_ECO_JIANLIAN_PRIVATE_KEY");
  if (!hubPublicKeyPem) missing.push("XILU_ECO_HUB_PUBLIC_KEY");

  return {
    enabled,
    configured: missing.length === 0,
    hubBaseUrl,
    jianlianKeyId,
    jianlianPrivateKeyPem,
    hubPublicKeyPem,
    auditExpireSeconds,
    missing,
  };
}
