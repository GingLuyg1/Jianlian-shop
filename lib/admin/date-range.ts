import { getShanghaiDayBoundsIso } from "@/lib/supabase/paginated-select";

const YMD_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseSingleBound(raw: string | null | undefined, edge: "start" | "end"): string | undefined {
  const value = String(raw ?? "").trim();
  if (!value) return undefined;

  if (YMD_PATTERN.test(value)) {
    const bounds = getShanghaiDayBoundsIso(value);
    if (!bounds) return undefined;
    return edge === "start" ? bounds.startIso : bounds.endIso;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return undefined;
  }
  return parsed.toISOString();
}

/**
 * Resolves admin filter date strings into UTC ISO timestamps for PostgREST `.gte`/`.lte`.
 * - Pure `YYYY-MM-DD` dates use Asia/Shanghai full-day bounds (`00:00:00.000+08:00` .. `23:59:59.999+08:00`).
 * - Legacy `datetime-local` or ISO strings fall back to `new Date(raw).toISOString()`.
 * - Invalid inputs fail closed to `undefined`.
 */
export function resolveAdminDateRangeBounds(
  startRaw?: string | null,
  endRaw?: string | null
): { startIso?: string; endIso?: string } {
  const startIso = parseSingleBound(startRaw, "start");
  const endIso = parseSingleBound(endRaw, "end");
  return { startIso, endIso };
}
