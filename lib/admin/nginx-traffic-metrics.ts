import fs from "node:fs";
import zlib from "node:zlib";

import { classifyCrawlerUserAgent } from "@/lib/analytics/bot-filter";

export type TrafficSourceEntry = {
  label: string;
  channel: "shared" | "api_v1";
  count: number;
};

export type DistributionTrafficBreakdown = {
  total: number;
  shared: number;
  apiV1: number;
  topSources: TrafficSourceEntry[];
};

export type CrawlerItemEntry = {
  name: string;
  count: number;
};

export type CrawlerTrafficBreakdown = {
  total: number;
  officialTotal: number;
  unofficialTotal: number;
  officialItems: CrawlerItemEntry[];
  unofficialItems: CrawlerItemEntry[];
};

export type HourlyTrafficPoint = {
  hour: number;
  distribution: DistributionTrafficBreakdown;
  crawler: CrawlerTrafficBreakdown;
};

export type DailyTrafficPoint = {
  day: string;
  distribution: DistributionTrafficBreakdown;
  crawler: CrawlerTrafficBreakdown;
};

export type AdminTrafficTrendPayload = {
  available: boolean;
  unavailableReason: string | null;
  checkedAt: string;
  retentionDays: number;
  todayKey: string;
  yesterdayKey: string;
  hourlyToday: HourlyTrafficPoint[];
  hourlyYesterday: HourlyTrafficPoint[];
  daily: DailyTrafficPoint[];
};

export type ParsedNginxLogEntry = {
  ip: string;
  timestampMs: number;
  dayKey: string;
  hour: number;
  method: string;
  path: string;
  status: number;
  userAgent: string;
};

const BUSINESS_TIME_ZONE = "Asia/Shanghai";
const DEFAULT_RETENTION_DAYS = 14;
const DEFAULT_NGINX_LOG_PATH = "/var/log/nginx/jianlian-shop.access.log";
const MAX_TOP_SOURCES = 5;

const NGINX_LOG_LINE_RE =
  /^(\S+)\s+\S+\s+\S+\s+\[([^\]]+)\]\s+"(\S+)\s+([^"\s]+)\s+[^"]*"\s+(\d{3})\s+\S+\s+"[^"]*"\s+"([^"]*)"/;

const NGINX_TIME_RE =
  /^(\d{2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2})\s+([+-]\d{4})$/;

const MONTH_INDEX: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

const BUSINESS_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const BUSINESS_HOUR_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: BUSINESS_TIME_ZONE,
  hour: "2-digit",
  hour12: false,
});

function formatBusinessDayKey(date: Date): string {
  return BUSINESS_DATE_FORMATTER.format(date);
}

function formatBusinessHour(date: Date): number {
  const hour = Number(BUSINESS_HOUR_FORMATTER.format(date)) % 24;
  return Number.isFinite(hour) ? hour : 0;
}

function shiftDayKey(dayKey: string, deltaDays: number): string {
  const base = new Date(`${dayKey}T00:00:00+08:00`);
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return formatBusinessDayKey(base);
}

function parseNginxTimestamp(raw: string): number | null {
  const match = raw.trim().match(NGINX_TIME_RE);
  if (!match) return null;
  const [, dd, mon, yyyy, hh, mm, ss, tz] = match;
  const monthIdx = MONTH_INDEX[mon];
  if (monthIdx === undefined) return null;

  const utcMs = Date.UTC(
    Number(yyyy),
    monthIdx,
    Number(dd),
    Number(hh),
    Number(mm),
    Number(ss),
  );
  if (!Number.isFinite(utcMs)) return null;

  const sign = tz.startsWith("-") ? -1 : 1;
  const tzHours = Number(tz.slice(1, 3));
  const tzMinutes = Number(tz.slice(3, 5));
  const offsetMs = sign * (tzHours * 60 + tzMinutes) * 60_000;
  return utcMs - offsetMs;
}

export function maskClientIp(rawIp: string): string {
  const ip = String(rawIp ?? "").trim();
  if (!ip || ip === "-") return "未知来源";

  // IPv4: 135.136.27.9 -> 135.136.*.9
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) {
    const parts = ip.split(".");
    return `${parts[0]}.${parts[1]}.*.${parts[3]}`;
  }

  // IPv6: 2402:1f00:8001:2116::600 -> 2402:1f00:...:600
  if (ip.includes(":")) {
    const normalized = ip.replace(/^\[|\]$/g, "");
    const parts = normalized.split(":").filter(Boolean);
    if (parts.length >= 3) {
      return `${parts[0]}:${parts[1]}:...:${parts[parts.length - 1]}`;
    }
    return `${parts[0] ?? "ipv6"}:...`;
  }

  return ip.slice(0, 12);
}

export function parseNginxLogLine(line: string): ParsedNginxLogEntry | null {
  if (!line || line.length < 20) return null;
  const match = line.match(NGINX_LOG_LINE_RE);
  if (!match) return null;
  const [, ip, rawTime, method, rawPath, rawStatus, userAgent] = match;
  const timestampMs = parseNginxTimestamp(rawTime);
  if (timestampMs === null) return null;
  const date = new Date(timestampMs);
  const status = Number(rawStatus);
  return {
    ip,
    timestampMs,
    dayKey: formatBusinessDayKey(date),
    hour: formatBusinessHour(date),
    method,
    path: rawPath,
    status: Number.isFinite(status) ? status : 0,
    userAgent: userAgent ?? "",
  };
}

type MutableBucket = {
  shared: number;
  apiV1: number;
  sourceCounts: Map<string, TrafficSourceEntry>;
  officialCounts: Map<string, number>;
  unofficialCounts: Map<string, number>;
};

function createMutableBucket(): MutableBucket {
  return {
    shared: 0,
    apiV1: 0,
    sourceCounts: new Map(),
    officialCounts: new Map(),
    unofficialCounts: new Map(),
  };
}

function finalizeBucket(bucket: MutableBucket): {
  distribution: DistributionTrafficBreakdown;
  crawler: CrawlerTrafficBreakdown;
} {
  const topSources = Array.from(bucket.sourceCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_TOP_SOURCES);

  const officialItems = Array.from(bucket.officialCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const unofficialItems = Array.from(bucket.unofficialCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const officialTotal = officialItems.reduce((sum, item) => sum + item.count, 0);
  const unofficialTotal = unofficialItems.reduce((sum, item) => sum + item.count, 0);

  return {
    distribution: {
      total: bucket.shared + bucket.apiV1,
      shared: bucket.shared,
      apiV1: bucket.apiV1,
      topSources,
    },
    crawler: {
      total: officialTotal + unofficialTotal,
      officialTotal,
      unofficialTotal,
      officialItems,
      unofficialItems,
    },
  };
}

function recordEntry(
  bucket: MutableBucket,
  entry: ParsedNginxLogEntry,
  ipLabelMap?: ReadonlyMap<string, string>,
): void {
  const isShared = entry.path.startsWith("/shared/");
  const isApiV1 = entry.path.startsWith("/api/v1/");

  if (isShared || isApiV1) {
    const channel: "shared" | "api_v1" = isShared ? "shared" : "api_v1";
    if (isShared) bucket.shared += 1;
    else bucket.apiV1 += 1;

    const maskedIp = maskClientIp(entry.ip);
    const boundLabel = ipLabelMap?.get(entry.ip);
    const label = boundLabel ? `${boundLabel} (${maskedIp})` : maskedIp;
    const key = `${channel}:${label}`;
    const existing = bucket.sourceCounts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      bucket.sourceCounts.set(key, { label, channel, count: 1 });
    }
    return;
  }

  const crawler = classifyCrawlerUserAgent(entry.userAgent);
  if (!crawler.isCrawler) return;

  const target = crawler.category === "official" ? bucket.officialCounts : bucket.unofficialCounts;
  target.set(crawler.name, (target.get(crawler.name) ?? 0) + 1);
}

export function aggregateNginxLogLines(
  lines: ReadonlyArray<string>,
  options?: {
    now?: Date;
    retentionDays?: number;
    ipLabelMap?: ReadonlyMap<string, string>;
  },
): Omit<AdminTrafficTrendPayload, "available" | "unavailableReason" | "checkedAt"> {
  const now = options?.now ?? new Date();
  const retentionDays = Math.max(1, Math.min(30, options?.retentionDays ?? DEFAULT_RETENTION_DAYS));
  const todayKey = formatBusinessDayKey(now);
  const yesterdayKey = shiftDayKey(todayKey, -1);
  const earliestDayKey = shiftDayKey(todayKey, -(retentionDays - 1));

  const hourlyTodayBuckets = Array.from({ length: 24 }, () => createMutableBucket());
  const hourlyYesterdayBuckets = Array.from({ length: 24 }, () => createMutableBucket());
  const dailyBuckets = new Map<string, MutableBucket>();
  for (let i = retentionDays - 1; i >= 0; i -= 1) {
    dailyBuckets.set(shiftDayKey(todayKey, -i), createMutableBucket());
  }

  for (const rawLine of lines) {
    // Fast pre-filter before regex parsing to keep CPU usage minimal on large access logs.
    if (
      !rawLine ||
      (!rawLine.includes("/shared/") &&
        !rawLine.includes("/api/v1/") &&
        !rawLine.includes("HTTP/"))
    ) {
      continue;
    }
    const entry = parseNginxLogLine(rawLine);
    if (!entry) continue;
    if (entry.dayKey < earliestDayKey || entry.dayKey > todayKey) continue;

    const dayBucket = dailyBuckets.get(entry.dayKey);
    if (dayBucket) {
      recordEntry(dayBucket, entry, options?.ipLabelMap);
    }

    if (entry.dayKey === todayKey) {
      recordEntry(hourlyTodayBuckets[entry.hour], entry, options?.ipLabelMap);
    } else if (entry.dayKey === yesterdayKey) {
      recordEntry(hourlyYesterdayBuckets[entry.hour], entry, options?.ipLabelMap);
    }
  }

  return {
    retentionDays,
    todayKey,
    yesterdayKey,
    hourlyToday: hourlyTodayBuckets.map((bucket, hour) => ({
      hour,
      ...finalizeBucket(bucket),
    })),
    hourlyYesterday: hourlyYesterdayBuckets.map((bucket, hour) => ({
      hour,
      ...finalizeBucket(bucket),
    })),
    daily: Array.from(dailyBuckets.entries()).map(([day, bucket]) => ({
      day,
      ...finalizeBucket(bucket),
    })),
  };
}

function buildEmptyTrafficPayload(
  unavailableReason: string,
  now: Date,
  retentionDays: number,
): AdminTrafficTrendPayload {
  const todayKey = formatBusinessDayKey(now);
  const yesterdayKey = shiftDayKey(todayKey, -1);
  return {
    available: false,
    unavailableReason,
    checkedAt: now.toISOString(),
    retentionDays,
    todayKey,
    yesterdayKey,
    hourlyToday: [],
    hourlyYesterday: [],
    daily: [],
  };
}

function listCandidateLogFiles(basePath: string, retentionDays: number): string[] {
  const files: string[] = [basePath, `${basePath}.1`];
  for (let i = 2; i <= retentionDays; i += 1) {
    files.push(`${basePath}.${i}.gz`);
  }
  return files;
}

function readLogFileLines(filePath: string): string[] {
  if (filePath.endsWith(".gz")) {
    const compressed = fs.readFileSync(filePath);
    const content = zlib.gunzipSync(compressed).toString("utf8");
    return content.split(/\r?\n/);
  }
  return fs.readFileSync(filePath, "utf8").split(/\r?\n/);
}

export function loadNginxTrafficMetrics(options?: {
  basePath?: string;
  now?: Date;
  retentionDays?: number;
  ipLabelMap?: ReadonlyMap<string, string>;
}): AdminTrafficTrendPayload {
  const now = options?.now ?? new Date();
  const retentionDays = Math.max(1, Math.min(30, options?.retentionDays ?? DEFAULT_RETENTION_DAYS));
  const basePath = (options?.basePath ?? process.env.ADMIN_TRAFFIC_NGINX_LOG_PATH ?? DEFAULT_NGINX_LOG_PATH).trim();

  if (!basePath) {
    return buildEmptyTrafficPayload("未配置访问日志路径，暂无法展示分销请求与爬虫流量", now, retentionDays);
  }

  const candidates = listCandidateLogFiles(basePath, retentionDays);
  const existingFiles: string[] = [];
  let permissionDenied = false;

  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        fs.accessSync(filePath, fs.constants.R_OK);
        existingFiles.push(filePath);
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "EACCES" || code === "EPERM") {
        permissionDenied = true;
      }
    }
  }

  if (existingFiles.length === 0) {
    const reason = permissionDenied
      ? "服务器访问日志读取权限受限，请检查服务运行权限"
      : "当前环境未检测到 Nginx 访问日志（线上服务器自动生效）";
    return buildEmptyTrafficPayload(reason, now, retentionDays);
  }

  const todayKey = formatBusinessDayKey(now);
  const yesterdayKey = shiftDayKey(todayKey, -1);
  const earliestDayKey = shiftDayKey(todayKey, -(retentionDays - 1));

  const hourlyTodayBuckets = Array.from({ length: 24 }, () => createMutableBucket());
  const hourlyYesterdayBuckets = Array.from({ length: 24 }, () => createMutableBucket());
  const dailyBuckets = new Map<string, MutableBucket>();
  for (let i = retentionDays - 1; i >= 0; i -= 1) {
    dailyBuckets.set(shiftDayKey(todayKey, -i), createMutableBucket());
  }

  let readSuccessCount = 0;
  for (const filePath of existingFiles) {
    let lines: string[];
    try {
      lines = readLogFileLines(filePath);
      readSuccessCount += 1;
    } catch {
      continue;
    }

    for (const rawLine of lines) {
      if (!rawLine || !rawLine.includes("HTTP/")) continue;
      const entry = parseNginxLogLine(rawLine);
      if (!entry) continue;
      if (entry.dayKey < earliestDayKey || entry.dayKey > todayKey) continue;

      const dayBucket = dailyBuckets.get(entry.dayKey);
      if (dayBucket) {
        recordEntry(dayBucket, entry, options?.ipLabelMap);
      }

      if (entry.dayKey === todayKey) {
        recordEntry(hourlyTodayBuckets[entry.hour], entry, options?.ipLabelMap);
      } else if (entry.dayKey === yesterdayKey) {
        recordEntry(hourlyYesterdayBuckets[entry.hour], entry, options?.ipLabelMap);
      }
    }
  }

  if (readSuccessCount === 0) {
    return buildEmptyTrafficPayload("访问日志读取失败，请检查日志格式与磁盘权限", now, retentionDays);
  }

  return {
    available: true,
    unavailableReason: null,
    checkedAt: now.toISOString(),
    retentionDays,
    todayKey,
    yesterdayKey,
    hourlyToday: hourlyTodayBuckets.map((bucket, hour) => ({
      hour,
      ...finalizeBucket(bucket),
    })),
    hourlyYesterday: hourlyYesterdayBuckets.map((bucket, hour) => ({
      hour,
      ...finalizeBucket(bucket),
    })),
    daily: Array.from(dailyBuckets.entries()).map(([day, bucket]) => ({
      day,
      ...finalizeBucket(bucket),
    })),
  };
}
