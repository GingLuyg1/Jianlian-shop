import { randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { syncBitrefillCostsAndRates } from "@/lib/providers/bitrefill/cost-sync-service";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import {
  checkRateLimit,
  readBoundedJsonBody,
  getInternalTaskRateLimitKey,
} from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

function getValidInternalBearer(request: Request) {
  const auth = String(request.headers.get("authorization") ?? "").trim();
  if (!auth.startsWith("Bearer ")) return false;
  const provided = auth.slice(7).trim();
  if (!provided) return false;
  const candidates = [
    process.env.INTERNAL_CRON_SECRET,
    process.env.INTERNAL_JOB_SECRET,
    process.env.CRON_SECRET,
  ]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
  const a = Buffer.from(provided);
  return candidates.find((expected) => {
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

function readOptions(input: Record<string, unknown>) {
  const numberOption = (key: string) => {
    const value = input[key];
    return value === undefined || value === null || value === "" ? undefined : Number(value);
  };
  return {
    markupPercent: numberOption("markupPercent"),
    simMarkupPercent: numberOption("simMarkupPercent"),
    capBufferPercent: numberOption("capBufferPercent"),
    maxPriceDriftPercent: numberOption("maxPriceDriftPercent"),
  };
}

async function runSync(request: Request, options: {
  mode: "dry_run" | "apply";
  updateRetailPrice: boolean;
  markupPercent?: number;
  simMarkupPercent?: number;
  capBufferPercent?: number;
  maxPriceDriftPercent?: number;
}) {
  const requestId = randomUUID();
  const bearer = getValidInternalBearer(request);
  if (!bearer) {
    return json({ error: "内部任务鉴权失败", code: "INTERNAL_CRON_UNAUTHORIZED", requestId }, 401);
  }

  const rate = checkRateLimit("internal_task", getInternalTaskRateLimitKey(bearer, "bitrefill_cost_sync"));
  if (!rate.allowed) return rate.response!;

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return json({ error: "数据库服务未就绪", code: "SERVICE_UNAVAILABLE", requestId }, 503);
  }

  try {
    const report = await syncBitrefillCostsAndRates(service, {
      ...options,
      notifyOnAnomaly: true,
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

export async function GET(request: Request) {
  const url = new URL(request.url);
  if (url.searchParams.get("mode") === "apply" || url.searchParams.get("updateRetailPrice") === "1") {
    return json({ error: "写入操作必须使用 POST", code: "BITREFILL_WRITE_REQUIRES_POST" }, 405);
  }
  return runSync(request, {
    mode: "dry_run",
    updateRetailPrice: false,
    ...readOptions(Object.fromEntries(url.searchParams.entries())),
  });
}

export async function POST(request: Request) {
  const parsed = await readBoundedJsonBody<Record<string, unknown>>(request, 8 * 1024);
  if (!parsed.ok) return parsed.response;
  const options = readOptions(parsed.data);
  return runSync(request, {
    mode: parsed.data.mode === "apply" ? "apply" : "dry_run",
    updateRetailPrice: parsed.data.updateRetailPrice === true,
    ...options,
  });
}
