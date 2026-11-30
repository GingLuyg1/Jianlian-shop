import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { syncBitrefillCostsAndRates } from "@/lib/providers/bitrefill/cost-sync-service";
import { hasValidBitrefillSyncBearer } from "@/lib/providers/bitrefill/sync-auth.mjs";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

function hasValidInternalBearer(request: Request) {
  return hasValidBitrefillSyncBearer(request.headers.get("authorization"));
}

export async function GET(request: Request) {
  const requestId = randomUUID();
  if (!hasValidInternalBearer(request)) {
    return json({ error: "内部任务鉴权失败", code: "INTERNAL_CRON_UNAUTHORIZED", requestId }, 401);
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return json({ error: "数据库服务未就绪", code: "SERVICE_UNAVAILABLE", requestId }, 503);
  }

  const url = new URL(request.url);
  const mode = url.searchParams.get("mode") === "apply" ? "apply" : "dry_run";
  const updateRetailPrice = url.searchParams.get("updateRetailPrice") === "1";
  const markupPercent = url.searchParams.get("markupPercent")
    ? Number(url.searchParams.get("markupPercent"))
    : undefined;
  const simMarkupPercent = url.searchParams.get("simMarkupPercent")
    ? Number(url.searchParams.get("simMarkupPercent"))
    : undefined;
  const capBufferPercent = url.searchParams.get("capBufferPercent")
    ? Number(url.searchParams.get("capBufferPercent"))
    : undefined;
  const maxPriceDriftPercent = url.searchParams.get("maxPriceDriftPercent")
    ? Number(url.searchParams.get("maxPriceDriftPercent"))
    : undefined;
  const scope = url.searchParams.get("scope") === "failed" ? "failed" : "all";

  try {
    const report = await syncBitrefillCostsAndRates(service, {
      mode,
      updateRetailPrice,
      markupPercent,
      simMarkupPercent,
      capBufferPercent,
      maxPriceDriftPercent,
      notifyOnAnomaly: true,
      scope,
    });
    return json({ ok: true, requestId, ...report });
  } catch (error) {
    console.error("[InternalBitrefillCostSync] failed", {
      requestId,
      message: error instanceof Error ? error.message : JSON.stringify(error),
    });
    return json({ error: "Bitrefill 定时成本同步失败", code: "BITREFILL_COST_SYNC_FAILED", requestId }, 503);
  }
}
