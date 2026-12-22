import type { SystemStatus } from "@/components/admin/dashboard/admin-dashboard-types";

type Status = SystemStatus["value"];
type Readiness = {
  status?: string;
  codeChecks?: { unifiedCallbackRoute?: boolean; completePaymentService?: boolean; reconciliationRecoveryUsesCompletePayment?: boolean };
  tableChecks?: Record<string, { ok?: boolean }>;
  coreDatabase?: {
    ok?: boolean;
    checks?: { completeRechargeRpc?: boolean; completeOrderRpc?: boolean; completePaymentSessionRpc?: boolean };
  };
};
type Version = {
  checked_at?: string;
  database?: { status?: string; database_reachable?: boolean };
  version?: { short_commit_sha?: string };
};
type SeriesCheck = {
  checkedAt?: string;
  auditReadable?: boolean | null;
  auditCheckedAt?: string | null;
  truncated?: boolean;
  deliveriesTruncated?: boolean;
};

// Two missed 90-second refreshes. Age the displayed result even if a request hangs.
export const DASHBOARD_STALE_AFTER_MS = 180_000;
// Keep series cache TTL strictly below DASHBOARD_STALE_AFTER_MS so cached checks
// never arrive already close to or past the 3-minute stale boundary.
export const DASHBOARD_SERIES_CACHE_TTL_MS = 90_000;
const STALE_AFTER_MS = DASHBOARD_STALE_AFTER_MS;

export function currentDashboardStatus(row: SystemStatus, now: number): Status {
  if (!row.checkedAt) return row.value === "正常" ? "未知" : row.value;
  return now - Date.parse(row.checkedAt) >= STALE_AFTER_MS ? "已过期" : row.value;
}

export function computeNextDashboardRefreshDelayMs(
  rows: readonly SystemStatus[] | null | undefined,
  now: number,
  options?: {
    minDelayMs?: number;
    maxDelayMs?: number;
    refreshBeforeStaleMs?: number;
  }
): { delayMs: number; forceFresh: boolean } {
  const minDelayMs = options?.minDelayMs ?? 25_000;
  const maxDelayMs = options?.maxDelayMs ?? 110_000;
  const refreshBeforeStaleMs = options?.refreshBeforeStaleMs ?? 35_000;

  let oldestCheckedAt = Number.POSITIVE_INFINITY;
  for (const row of rows ?? []) {
    if (!row.checkedAt) continue;
    const parsed = Date.parse(row.checkedAt);
    if (Number.isFinite(parsed) && parsed < oldestCheckedAt) {
      oldestCheckedAt = parsed;
    }
  }

  if (!Number.isFinite(oldestCheckedAt)) {
    return { delayMs: maxDelayMs, forceFresh: false };
  }

  const ageMs = Math.max(0, now - oldestCheckedAt);
  const refreshTargetMs = STALE_AFTER_MS - refreshBeforeStaleMs;
  const remainingMs = refreshTargetMs - ageMs;
  const delayMs = Math.max(minDelayMs, Math.min(maxDelayMs, remainingMs));
  // If the oldest check will exceed cache TTL when the refresh fires, request a fresh probe.
  const forceFresh = ageMs + delayMs >= DASHBOARD_SERIES_CACHE_TTL_MS;
  return { delayMs, forceFresh };
}

function check(...signals: unknown[]): Status {
  if (signals.includes(false)) return "异常";
  return signals.every((value) => value === true) ? "正常" : "未知";
}

export async function fetchDashboardProbe<T>(url: string) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error("DASHBOARD_PROBE_UNAVAILABLE");
  const payload: T = await response.json();
  return { payload, receivedAt: new Date().toISOString() };
}

type Probe<T> = PromiseSettledResult<{ payload: T; receivedAt: string }>;
export type { Readiness as DashboardReadiness, Version as DashboardVersion, SeriesCheck as DashboardSeriesCheck };

export function buildDashboardStatuses({
  readiness, version, series, refreshFailed, deliveryFailed,
}: {
  readiness: Probe<Readiness>;
  version: Probe<Version>;
  series: SeriesCheck | null;
  refreshFailed: boolean;
  deliveryFailed: boolean | null;
}): SystemStatus[] {
  const payment = readiness.status === "fulfilled" ? readiness.value.payload : null;
  const paymentAt = readiness.status === "fulfilled" ? readiness.value.receivedAt : null;
  const code = payment?.codeChecks;
  const tables = payment?.tableChecks;
  const core = payment?.coreDatabase;
  const info = version.status === "fulfilled" ? version.value.payload : null;
  const db = info?.database;
  const sha = info?.version?.short_commit_sha;
  const commit = typeof sha === "string" && /^[0-9a-f]{7,12}$/i.test(sha) ? sha : undefined;
  const paymentCheck = (...signals: unknown[]) => readiness.status === "rejected" ? "异常" : check(...signals);
  const row = (label: string, status: Status, time?: string | null, href?: string, detail?: string): SystemStatus => {
    const checkedAt = typeof time === "string" && Number.isFinite(Date.parse(time)) ? time : null;
    const value = status === "正常" && !checkedAt ? "未知" : status;
    return { label, value, checkedAt, lastSuccessAt: value === "正常" ? checkedAt : null, href, detail };
  };

  return [
    row("数据库连接", version.status === "rejected" || db?.status === "blocked" ? "异常"
      : db?.status === "not_configured" ? "未接入" : db?.status === "ok" ? check(db.database_reachable) : "未知",
      info?.checked_at, "/admin/system/database"),
    row("支付平台接入", readiness.status === "rejected" || payment?.status === "blocked" ? "异常"
      : payment?.status === "partial" ? "部分配置" : payment?.status === "ready" ? "正常" : "未知", paymentAt, "/admin/payments"),
    row("支付回调就绪检查", paymentCheck(code?.unifiedCallbackRoute, tables?.payment_callback_logs?.ok), paymentAt, "/admin/payments"),
    row("充值入账事务", paymentCheck(core?.ok, core?.checks?.completeRechargeRpc), paymentAt, "/admin/recharges"),
    row("订单支付事务", paymentCheck(code?.completePaymentService, core?.ok, core?.checks?.completeOrderRpc,
      core?.checks?.completePaymentSessionRpc), paymentAt, "/admin/orders"),
    row("自动发货异常检查", !series || deliveryFailed ? "异常" : (series.deliveriesTruncated ?? series.truncated) ? "数据不完整" : deliveryFailed === false ? "正常" : "未知",
      series?.checkedAt, "/admin/orders?attention=auto_delivery_failed"),
    row("支付对账就绪检查", paymentCheck(code?.reconciliationRecoveryUsesCompletePayment, tables?.payment_reconciliations?.ok),
      paymentAt, "/admin/payments"),
    row("审计日志读取", !series ? "异常" : series.auditReadable === null ? "无权限" : check(series.auditReadable),
      series?.auditCheckedAt, series?.auditReadable === null ? undefined : "/admin/audit-logs"),
    row("当前部署版本", version.status === "rejected" ? "异常" : commit ? "正常" : "未知", info?.checked_at, "/admin/system", commit),
    row("看板数据刷新", !series || refreshFailed ? "异常" : series.truncated ? "数据不完整" : "正常", series?.checkedAt),
  ];
}

export function retainLastSuccess(rows: SystemStatus[], previous: SystemStatus[] = []) {
  return rows.map((row) => {
    const last = previous.find((item) => item.label === row.label)?.lastSuccessAt;
    if (!last || row.value === "无权限" || (row.lastSuccessAt && row.lastSuccessAt >= last)) return row;
    return { ...row, lastSuccessAt: last };
  });
}
