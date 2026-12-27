import "server-only";

import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { encryptAgentSecret } from "@/lib/v1/agent-secret-crypto.mjs";
import { extractAllowlistedTgCodeUrls } from "@/lib/tg-code/upstream-parser.mjs";

export const DEFAULT_TG_CODE_PUBLIC_ORIGIN = "https://xn--89q526e9kvbyb.store";

export function resolveTgCodePublicOrigin(env: Record<string, string | undefined> = process.env): string {
  const raw = typeof env?.TG_CODE_PUBLIC_ORIGIN === "string" ? env.TG_CODE_PUBLIC_ORIGIN.trim() : "";
  if (raw) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "https:" && parsed.hostname) {
        return raw.replace(/\/+$/, "");
      }
    } catch {
      // Fall back to default origin if env value is invalid.
    }
  }
  return DEFAULT_TG_CODE_PUBLIC_ORIGIN;
}

export const TG_CODE_PUBLIC_ORIGIN = resolveTgCodePublicOrigin();

export function buildTgCodePublicUrl(token: string, origin = resolveTgCodePublicOrigin()): string {
  return `${origin.replace(/\/+$/, "")}/tg-code/${encodeURIComponent(token)}`;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function isMissingProxyTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const msg = String(error.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("relation \"public.delivery_link_proxies\" does not exist") ||
    msg.includes("could not find the table 'public.delivery_link_proxies'")
  );
}

/**
 * Idempotently creates encrypted white-label proxy records for every allowlisted
 * TG API code URL found in newly delivered `digital_delivery_secrets` for `orderId`.
 *
 * Gracefully no-ops if the table has not yet been migrated so live fulfillment is never blocked.
 */
export async function ensureTgCodeProxiesForOrder(
  service: SupabaseClient,
  orderId: string
): Promise<{ created: number; existing: number }> {
  const normalizedOrderId = String(orderId ?? "").trim();
  if (!normalizedOrderId) return { created: 0, existing: 0 };

  const { data: deliveries, error: delivErr } = await service
    .from("order_deliveries")
    .select("id")
    .eq("order_id", normalizedOrderId)
    .eq("delivery_status", "delivered");

  if (delivErr || !Array.isArray(deliveries) || deliveries.length === 0) {
    return { created: 0, existing: 0 };
  }

  const deliveryIds = deliveries.map((d) => String(d.id ?? "").trim()).filter(Boolean);
  if (deliveryIds.length === 0) return { created: 0, existing: 0 };

  const { data: secrets, error: secErr } = await service
    .from("digital_delivery_secrets")
    .select("delivery_id, content")
    .in("delivery_id", deliveryIds);

  if (secErr || !Array.isArray(secrets) || secrets.length === 0) {
    return { created: 0, existing: 0 };
  }

  const candidates: Array<{
    deliveryId: string;
    url: string;
    urlHash: string;
    host: string;
    phoneHint: string | null;
  }> = [];

  const seenPair = new Set<string>();
  for (const row of secrets as Array<{ delivery_id?: unknown; content?: unknown }>) {
    const deliveryId = String(row.delivery_id ?? "").trim();
    const content = typeof row.content === "string" ? row.content : "";
    if (!deliveryId || !content) continue;
    const extracted = extractAllowlistedTgCodeUrls(content);
    for (const item of extracted) {
      const urlHash = sha256Hex(item.url);
      const pairKey = `${deliveryId}:${urlHash}`;
      if (seenPair.has(pairKey)) continue;
      seenPair.add(pairKey);
      candidates.push({
        deliveryId,
        url: item.url,
        urlHash,
        host: item.host,
        phoneHint: item.phoneHint,
      });
    }
  }

  if (candidates.length === 0) return { created: 0, existing: 0 };

  const { data: existingRows, error: existErr } = await service
    .from("delivery_link_proxies")
    .select("order_delivery_id, upstream_url_sha256")
    .in("order_delivery_id", deliveryIds);

  if (existErr) {
    if (isMissingProxyTableError(existErr)) {
      return { created: 0, existing: 0 };
    }
    throw existErr;
  }

  const existingSet = new Set<string>(
    ((existingRows ?? []) as Array<{ order_delivery_id?: unknown; upstream_url_sha256?: unknown }>).map(
      (r) => `${String(r.order_delivery_id ?? "")}:${String(r.upstream_url_sha256 ?? "")}`
    )
  );

  let created = 0;
  let existing = 0;
  for (const c of candidates) {
    const pairKey = `${c.deliveryId}:${c.urlHash}`;
    if (existingSet.has(pairKey)) {
      existing += 1;
      continue;
    }

    const token = randomBytes(16).toString("hex");
    const ciphertext = encryptAgentSecret(c.url);
    const { error: insErr } = await service.from("delivery_link_proxies").insert({
      token,
      order_id: normalizedOrderId,
      order_delivery_id: c.deliveryId,
      provider_host: c.host,
      upstream_url_ciphertext: ciphertext,
      upstream_url_sha256: c.urlHash,
      phone_hint: c.phoneHint,
      status: "active",
    });

    if (insErr) {
      // Unique constraint conflict means another concurrent worker created it first.
      if (String(insErr.code ?? "") === "23505") {
        existing += 1;
        continue;
      }
      if (isMissingProxyTableError(insErr)) {
        return { created, existing };
      }
      console.error("[TgCodeProxy] insert failed:", insErr.message);
      continue;
    }
    created += 1;
    existingSet.add(pairKey);
  }

  return { created, existing };
}

/**
 * Replaces allowlisted upstream TG API URLs in customer-facing delivery content
 * with white-label `https://xn--89q526e9kvbyb.store/tg-code/{token}` links (ASCII
 * Punycode of `点击这里.store`, configurable via `TG_CODE_PUBLIC_ORIGIN`) ONLY when
 * an active proxy record exists for that `(deliveryId, url_sha256)`.
 *
 * Legacy `https://www.jianlian.shop/tg-code/{token}` links remain compatible, and
 * legacy orders without proxy rows remain untouched.
 */
export async function applyTgCodeProxiesToDeliveries(
  service: SupabaseClient,
  entries: Array<{ deliveryId: string; content: string | null }>
): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  const lookupIds: string[] = [];

  for (const entry of entries) {
    result.set(entry.deliveryId, entry.content);
    if (
      entry.deliveryId &&
      typeof entry.content === "string" &&
      entry.content.includes("http") &&
      extractAllowlistedTgCodeUrls(entry.content).length > 0
    ) {
      lookupIds.push(entry.deliveryId);
    }
  }

  if (lookupIds.length === 0) return result;

  const uniqueIds = Array.from(new Set(lookupIds));
  const tokenByDeliveryAndHash = new Map<string, string>();

  for (let i = 0; i < uniqueIds.length; i += 200) {
    const slice = uniqueIds.slice(i, i + 200);
    const { data: rows, error } = await service
      .from("delivery_link_proxies")
      .select("order_delivery_id, upstream_url_sha256, token, status")
      .in("order_delivery_id", slice)
      .eq("status", "active");

    if (error) {
      // Fail-open to original content when proxy table is missing or temporarily unavailable
      // so customer order lookup never breaks.
      if (!isMissingProxyTableError(error)) {
        console.error("[TgCodeProxy] lookup failed:", error.message);
      }
      return result;
    }

    for (const r of (rows ?? []) as Array<{
      order_delivery_id?: unknown;
      upstream_url_sha256?: unknown;
      token?: unknown;
    }>) {
      const did = String(r.order_delivery_id ?? "").trim();
      const hash = String(r.upstream_url_sha256 ?? "").trim();
      const token = String(r.token ?? "").trim();
      if (did && hash && token) {
        tokenByDeliveryAndHash.set(`${did}:${hash}`, token);
      }
    }
  }

  if (tokenByDeliveryAndHash.size === 0) return result;

  for (const entry of entries) {
    if (typeof entry.content !== "string" || !entry.content) continue;
    const extracted = extractAllowlistedTgCodeUrls(entry.content);
    if (extracted.length === 0) continue;

    let rewritten = entry.content;
    for (const item of extracted) {
      const hash = sha256Hex(item.url);
      const token = tokenByDeliveryAndHash.get(`${entry.deliveryId}:${hash}`);
      if (token) {
        rewritten = rewritten.split(item.url).join(buildTgCodePublicUrl(token));
      }
    }
    result.set(entry.deliveryId, rewritten);
  }

  return result;
}
