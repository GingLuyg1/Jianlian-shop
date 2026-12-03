import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Constant-time secret verification using SHA-256 digest comparison so length
 * differences never leak timing information.
 */
export function verifyInternalSecret(provided: string | null | undefined, expected: string | null | undefined): boolean {
  const a = String(provided ?? "").trim();
  const b = String(expected ?? "").trim();
  if (!a || !b) return false;
  const hashA = createHash("sha256").update(a).digest();
  const hashB = createHash("sha256").update(b).digest();
  return timingSafeEqual(hashA, hashB);
}
