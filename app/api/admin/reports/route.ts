import { NextResponse } from "next/server";

import { getServerAdminContext } from "@/lib/auth/require-admin";
import { loadBusinessReport, normalizeReportError, normalizeReportRange } from "@/lib/reports/business-reports";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const admin = await getServerAdminContext();
  if (!admin.ok) return NextResponse.json({ error: admin.message }, { status: admin.status });

  try {
    const url = new URL(request.url);
    const range = normalizeReportRange(url.searchParams.get("start"), url.searchParams.get("end"));
    const reader = getSupabaseServiceRoleClient() ?? admin.supabase;
    const report = await loadBusinessReport(reader, range);
    // Strip bulk raw table dumps (profiles/refunds/balance_transactions) from the
    // summary endpoint; raw CSV exports remain gated behind super-admin export routes.
    const { raw: _omittedRaw, ...safeReport } = report;
    void _omittedRaw;
    return NextResponse.json(safeReport);
  } catch (error) {
    return NextResponse.json({ error: normalizeReportError(error, "经营报表加载失败") }, { status: 400 });
  }
}
