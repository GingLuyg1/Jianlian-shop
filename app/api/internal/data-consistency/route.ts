import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { runDataConsistencyScan } from "@/lib/consistency/scanner";

export const dynamic = "force-dynamic";

function secretsMatch(supplied: string | null | undefined, expected: string): boolean {
  if (!supplied || !expected) return false;
  const a = createHash("sha256").update(supplied).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function authorized(request: Request) {
  const secret = process.env.DATA_CONSISTENCY_SCAN_SECRET;
  if (!secret) return { ok: false, status: 503, error: "数据巡检密钥未配置。" };
  const header = request.headers.get("x-data-consistency-secret") ?? request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  return secretsMatch(header, secret) ? { ok: true } : { ok: false, status: 401, error: "无权执行数据巡检。" };
}

export async function POST(request: Request) {
  const auth = authorized(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const result = await runDataConsistencyScan({ runType: "scheduled", persist: true, triggeredBy: null });
  return NextResponse.json(result);
}

export async function GET(request: Request) {
  const auth = authorized(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  return NextResponse.json({ ok: true });
}
