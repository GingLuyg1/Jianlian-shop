import { timingSafeEqual } from "node:crypto";

function cleanSecret(value) {
  const secret = String(value ?? "").trim();
  return secret.length >= 24 && secret.length <= 4096 ? secret : "";
}

export function hasValidBitrefillSyncBearer(authorization, env = process.env) {
  const match = /^Bearer\s+([^\s]+)$/i.exec(String(authorization ?? "").trim());
  if (!match || match[1].length > 4096) return false;
  const provided = Buffer.from(match[1]);
  const dedicated = cleanSecret(env.BITREFILL_COST_SYNC_SECRET);
  const candidates = dedicated
    ? [dedicated]
    : [env.INTERNAL_CRON_SECRET, env.INTERNAL_JOB_SECRET, env.CRON_SECRET]
        .map(cleanSecret)
        .filter(Boolean);
  return candidates.some((expected) => {
    const candidate = Buffer.from(expected);
    return provided.length === candidate.length && timingSafeEqual(provided, candidate);
  });
}
