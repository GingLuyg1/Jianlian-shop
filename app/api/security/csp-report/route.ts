import { NextResponse } from "next/server";

import { summarizeCspReports } from "@/lib/security/csp-report.mjs";
import { checkRateLimit, getRequestSourceKey, readBoundedJsonBody } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

const MAX_REPORT_BYTES = 16 * 1024;

function noContent() {
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store, max-age=0" } });
}

/**
 * CSP Report-Only collector (P2-3).
 * - Public, unauthenticated, POST only; bounded body (16KB) and per-IP rate limit.
 * - No database access: only a sanitized one-line summary goes to the server log
 *   (directive, blocked origin, document path without query). Never logs raw payloads.
 */
export async function POST(request: Request) {
  const rate = checkRateLimit("csp_report", getRequestSourceKey(request));
  if (!rate.allowed) return noContent();

  const parsed = await readBoundedJsonBody<unknown>(request, MAX_REPORT_BYTES);
  if (!parsed.ok) return noContent();

  const summaries = summarizeCspReports(parsed.data);
  if (summaries.length > 0) {
    console.warn(`[csp-report] ${JSON.stringify(summaries)}`);
  }
  return noContent();
}
