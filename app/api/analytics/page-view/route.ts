import { identity } from "@/lib/analytics/identity";
import { isDistributionApiPath, isNonHumanVisitorUserAgent } from "@/lib/analytics/bot-filter";
import { cleanPath, kinds, source, uuid } from "@/lib/analytics/privacy";
import { NextResponse } from "next/server";

import {
  createBehaviorEventBuffer,
  createPageViewBuffer,
  type BehaviorEventInsertRow,
  type PageViewInsertRow,
} from "@/lib/analytics/page-view-buffer";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { createRequestId, logServerEvent } from "@/lib/monitoring/logger";

const MAX_BODY_BYTES = 4096;
const DUPLICATE_WINDOW_MS = 2500;
const BEHAVIOR_DUPLICATE_WINDOW_MS = 5000;
const FLUSH_INTERVAL_MS = 12_000;
const FLUSH_BATCH_SIZE = 50;
const MAX_DEDUP_ENTRIES = 10_000;

const pageViewBuffer = createPageViewBuffer({
  duplicateWindowMs: DUPLICATE_WINDOW_MS,
  maxDedupEntries: MAX_DEDUP_ENTRIES,
  flushIntervalMs: FLUSH_INTERVAL_MS,
  flushBatchSize: FLUSH_BATCH_SIZE,
  writeBatch: async (rows: PageViewInsertRow[]) => {
    const client = getSupabaseServiceRoleClient();
    if (!client) return { error: new Error("service_role_unavailable") };
    const { error } = await client.from("page_visit_events").insert(rows);
    return { error: error ?? null };
  },
  onFlushError: (databaseError, batchSize) => {
    const requestId = createRequestId("pageview-batch");
    const databaseCode =
      databaseError && typeof databaseError === "object"
        ? String((databaseError as { code?: unknown }).code ?? "").slice(
            0,
            80,
          ) || null
        : null;
    logServerEvent({
      level: "warn",
      category: "performance",
      event: "page_view_batch_write_failed",
      message: "Buffered page-view batch could not be written.",
      route: "/api/analytics/page-view",
      method: "POST",
      statusCode: 202,
      requestId,
      errorCode: databaseCode ?? "DATABASE_WRITE_FAILED",
      metadata: { batchSize },
    });
  },
});

const behaviorEventBuffer = createBehaviorEventBuffer({
  duplicateWindowMs: BEHAVIOR_DUPLICATE_WINDOW_MS,
  maxDedupEntries: MAX_DEDUP_ENTRIES,
  flushIntervalMs: FLUSH_INTERVAL_MS,
  flushBatchSize: FLUSH_BATCH_SIZE,
  writeBatch: async (rows: BehaviorEventInsertRow[]) => {
    const client = getSupabaseServiceRoleClient();
    if (!client) return { error: new Error("service_role_unavailable") };
    const { error } = await client.from("behavior_events").insert(rows);
    return { error: error ?? null };
  },
  onFlushError: (databaseError, batchSize) => {
    const requestId = createRequestId("behavior-batch");
    const databaseCode =
      databaseError && typeof databaseError === "object"
        ? String((databaseError as { code?: unknown }).code ?? "").slice(
            0,
            80,
          ) || null
        : null;
    logServerEvent({
      level: "warn",
      category: "performance",
      event: "behavior_event_batch_write_failed",
      message: "Buffered behavior-event batch could not be written.",
      route: "/api/analytics/page-view",
      method: "POST",
      statusCode: 202,
      requestId,
      errorCode: databaseCode ?? "DATABASE_WRITE_FAILED",
      metadata: { batchSize },
    });
  },
});

function json(body: unknown, status = 200) {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

function telemetryUnavailable(
  reason: "service_role_unavailable" | "database_write_failed",
  databaseError?: unknown,
) {
  const requestId = createRequestId("pageview");
  const databaseCode =
    databaseError && typeof databaseError === "object"
      ? String((databaseError as { code?: unknown }).code ?? "").slice(0, 80) ||
        null
      : null;
  logServerEvent({
    level: "warn",
    category: "performance",
    event: "page_view_telemetry_unavailable",
    message: "Page-view telemetry was accepted but could not be stored.",
    route: "/api/analytics/page-view",
    method: "POST",
    statusCode: 202,
    requestId,
    errorCode: databaseCode ?? reason.toUpperCase(),
    metadata: { reason },
  });
  return json(
    {
      ok: true,
      accepted: true,
      stored: false,
      reason: "telemetry_unavailable",
      request_id: requestId,
    },
    202,
  );
}

function inferPageType(path: string) {
  if (path === "/") return "home";
  if (path.startsWith("/products/")) return "product_detail";
  if (path.startsWith("/products")) return "product_list";
  if (path.startsWith("/login") || path.startsWith("/register")) return "auth";
  if (path.startsWith("/order-query")) return "order_query";
  if (
    path.startsWith("/legal") ||
    path.startsWith("/privacy") ||
    path.startsWith("/terms")
  )
    return "legal";
  return "public_page";
}

export async function POST(request: Request) {
  const { checkRateLimit, getRequestSourceKey } =
    await import("@/lib/security/rate-limit");
  const sourceKey = getRequestSourceKey(request);
  const rateLimit = checkRateLimit(
    "analytics_page_view",
    `pv:${sourceKey}`,
  );
  if (!rateLimit.allowed)
    return json({ ok: true, skipped: true, reason: "rate_limited" });

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES)
    return json({ ok: false, error: "统计请求过大" }, 413);

  const userAgent = request.headers.get("user-agent") ?? "";
  if (isNonHumanVisitorUserAgent(userAgent)) {
    return json({ ok: true, skipped: true, reason: "bot" });
  }

  if (
    request.headers.get("sec-fetch-site") !== "same-origin" ||
    !request.headers.get("content-type")?.startsWith("application/json") ||
    !contentLength
  )
    return json({ ok: false }, 403);
  const body = await request.json().catch(() => null);
  const keys = identity(body?.visitorKey, body?.sessionKey);
  const pagePath = cleanPath(body?.path);
  if (!keys || !pagePath) return json({ ok: false }, 400);
  if (isDistributionApiPath(pagePath)) {
    return json({ ok: true, skipped: true, reason: "distribution_api" });
  }
  const service = getSupabaseServiceRoleClient();
  if (!service) return telemetryUnavailable("service_role_unavailable");
  const { kind, product, sku } = body;
  if (kind !== "page") {
    const behaviorLimit = checkRateLimit(
      "analytics_behavior_event",
      `bhv:${sourceKey}`,
    );
    if (!behaviorLimit.allowed) {
      return json({ ok: true, skipped: true, reason: "rate_limited" });
    }
    if (
      !kinds.includes(kind) ||
      (product !== undefined && product !== null && typeof product !== "string") ||
      (sku !== undefined && sku !== null && typeof sku !== "string")
    ) {
      return json({ ok: false }, 400);
    }

    const productId =
      typeof product === "string" && product.trim() ? product.trim() : null;
    const skuId =
      typeof sku === "string" && sku.trim() ? sku.trim() : null;
    const isProductlessKind = kind === "search" || kind === "empty";

    if (isProductlessKind) {
      if (productId !== null || skuId !== null) {
        return json({ ok: false }, 400);
      }
    } else {
      // Table CHECK ((kind in ('search','empty')) = (product_id is null)):
      // non-search/empty events MUST carry a valid UUID product_id, otherwise a
      // single NULL row triggers SQLSTATE 23514 and aborts the entire 50-row batch.
      if (productId === null) {
        if (kind === "payment_error") {
          return json({ ok: true, skipped: true, reason: "missing_product_id" }, 202);
        }
        return json({ ok: false }, 400);
      }
      if (!uuid.test(productId) || (skuId !== null && !uuid.test(skuId))) {
        return json({ ok: false }, 400);
      }
    }

    const { duplicate } = behaviorEventBuffer.enqueue({
      ...keys,
      kind,
      product_id: isProductlessKind ? null : productId,
      sku_id: isProductlessKind ? null : skuId,
    });
    if (duplicate) {
      return json({ ok: true, skipped: true, reason: "duplicate" });
    }
    return json({ ok: true, stored: true, buffered: true }, 202);
  }
  const host =
    typeof body.referrer === "string" ? source(body.referrer) : "直接或站内";
  const { duplicate } = pageViewBuffer.enqueue({
    ...keys,
    visit_date: new Date().toISOString(),
    page_path: pagePath,
    referrer_path:
      host === "直接或站内"
        ? null
        : host === "其他外部"
          ? "other.external"
          : host,
    user_id: null,
    user_agent_hash: null,
    ip_hash: null,
    metadata: {
      device: /ipad|tablet|android(?!.*mobile)/i.test(userAgent)
        ? "平板"
        : /mobile|iphone/i.test(userAgent)
          ? "手机"
          : "桌面",
      source: "frontend_page_view",
      version: 3,
      page_type: inferPageType(pagePath),
      environment: process.env.NODE_ENV,
    },
  });
  if (duplicate) {
    return json({ ok: true, skipped: true, reason: "duplicate" });
  }

  return json({ ok: true, stored: true, buffered: true });
}
