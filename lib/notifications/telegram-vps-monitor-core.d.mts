export type VpsHealthCheckItem = {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
};

export type VpsHealthMetrics = {
  uptimeSeconds: number;
  cpuCores: number;
  load5: number;
  loadLimit: number;
  memAvailMb: number;
  memTotalMb: number;
  memMinMb: number;
  swapUsedMb: number;
  swapTotalMb: number;
  swapPct: number;
  swapMaxPct: number;
  diskUsedPct: number;
  diskAvailGb: string;
  diskTotalGb: string;
  diskMaxPct: number;
  fail2banBanned?: number | null;
};

export function formatBeijingTime(input?: Date | number | string): string;
export function formatUptimeZh(seconds: number): string;

export function formatVpsMonitorStatusHtml(input: {
  title?: string;
  checks: VpsHealthCheckItem[];
  metrics: VpsHealthMetrics;
  checkedAt?: Date | number | string;
  footerNote?: string;
}): string;

export function formatVpsMonitorAlertHtml(input: {
  items: Array<{ label: string; detail: string; consecutiveFails: number }>;
  uptimeSeconds?: number;
  checkedAt?: Date | number | string;
}): string;

export function formatVpsMonitorRecoveryHtml(input: {
  items: Array<{ label: string; detail: string; downMinutes: number }>;
  checkedAt?: Date | number | string;
}): string;
