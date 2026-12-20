import { requireApiAdmin } from "@/lib/admin/api-auth";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { report, type Row } from "@/lib/analytics/report";
export async function GET(request: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const service = getSupabaseServiceRoleClient();
  const f = new URL(request.url).searchParams;
  const date = (k: string) =>
    /^\d{4}-\d\d-\d\d$/.test(f.get(k) || "")
      ? Date.parse(f.get(k) + "T00:00:00+08:00")
      : NaN;
  const minutes = (key: string, fallback: string) => {
    const value = f.get(key) || fallback;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return NaN;
    const [hour, minute] = value.split(":").map(Number);
    return (hour * 60 + minute) * 60000;
  };
  const lo = date("from") + minutes("start", "00:00"),
    hi = date("to") + minutes("end", "23:59") + 60000;
  if (!(hi > lo && hi - lo <= 31 * 86400000))
    return Response.json(
      { error: "请选择不超过 31 天的有效时间段" },
      { status: 400 },
    );
  const result = await service?.rpc("behavior_window", {
    lo: new Date(lo).toISOString(),
    hi: new Date(hi).toISOString(),
  });
  if (!result || result.error)
    return Response.json(
      { error: "分析暂不可用，请检查迁移或缩短时间范围" },
      { status: 503 },
    );
  const rows: Row[] = result.data || [];
  if (rows.length > 30000)
    return Response.json(
      { error: "超过三万条，请缩短日期范围" },
      { status: 422 },
    );
  return Response.json(report(rows, f, hi), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
