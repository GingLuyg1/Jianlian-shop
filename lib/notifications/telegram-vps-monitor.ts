import "server-only";

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";

import {
  formatVpsMonitorStatusHtml,
  type VpsHealthCheckItem,
  type VpsHealthMetrics,
} from "@/lib/notifications/telegram-vps-monitor-core.mjs";

const MEM_MIN_MB = 350;
const SWAP_MAX_PCT = 85;
const DISK_MAX_PCT = 85;

function runCmdSafe(cmd: string, args: string[], timeout = 4000): { ok: boolean; out: string } {
  try {
    const out = execFileSync(cmd, args, {
      encoding: "utf8",
      timeout,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, out: out.trim() };
  } catch (err) {
    const e = err as { stdout?: unknown; stderr?: unknown; message?: unknown };
    return {
      ok: false,
      out: String(e?.stdout ?? e?.stderr ?? e?.message ?? "").trim(),
    };
  }
}

async function probeLocalHttp(
  url: string,
  options: { acceptBelow500?: boolean; expectBodySubstr?: string } = {}
): Promise<{ ok: boolean; detail: string }> {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(4000),
    });
    const body = options.expectBodySubstr ? await res.text().catch(() => "") : "";
    const statusOk = options.acceptBelow500 ? res.status < 500 : res.status >= 200 && res.status < 400;
    const bodyOk = !options.expectBodySubstr || body.includes(options.expectBodySubstr);
    if (statusOk && bodyOk) {
      return { ok: true, detail: `HTTP ${res.status}` };
    }
    return { ok: false, detail: `HTTP ${res.status}${bodyOk ? "" : " 响应异常"}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, detail: msg.length > 40 ? `${msg.slice(0, 39)}…` : msg };
  }
}

function checkSystemdUnit(unit: string): { ok: boolean; detail: string } {
  const r = runCmdSafe("systemctl", ["is-active", unit], 3500);
  if (r.ok && r.out === "active") return { ok: true, detail: "active" };
  return { ok: false, detail: r.out || "inactive" };
}

function checkDockerContainer(name: string): { ok: boolean; detail: string } {
  const r = runCmdSafe("docker", ["inspect", "-f", "{{.State.Status}}", name], 4000);
  if (r.ok && r.out === "running") return { ok: true, detail: "running" };
  return { ok: false, detail: r.out || "not running" };
}

function readFail2banBannedCount(): number | null {
  const r = runCmdSafe("fail2ban-client", ["status", "sshd"], 3500);
  if (!r.ok) return null;
  const m = r.out.match(/Currently banned:\s*(\d+)/i);
  return m ? Number(m[1]) : null;
}

function readMemoryInfo(): { memAvailMb: number; memTotalMb: number; swapUsedMb: number; swapTotalMb: number; swapPct: number } {
  try {
    const raw = fs.readFileSync("/proc/meminfo", "utf8");
    const map: Record<string, number> = {};
    for (const line of raw.split("\n")) {
      const m = line.match(/^(\w+):\s+(\d+)\s+kB/);
      if (m) map[m[1]] = Number(m[2]);
    }
    const memTotalMb = Math.round((map.MemTotal ?? 0) / 1024);
    const memAvailMb = Math.round((map.MemAvailable ?? 0) / 1024);
    const swapTotalKb = map.SwapTotal ?? 0;
    const swapFreeKb = map.SwapFree ?? 0;
    const swapUsedKb = Math.max(0, swapTotalKb - swapFreeKb);
    const swapTotalMb = Math.round(swapTotalKb / 1024);
    const swapUsedMb = Math.round(swapUsedKb / 1024);
    const swapPct = swapTotalKb > 0 ? Math.round((swapUsedKb / swapTotalKb) * 100) : 0;
    return { memAvailMb, memTotalMb, swapUsedMb, swapTotalMb, swapPct };
  } catch {
    const memTotalMb = Math.round(os.totalmem() / (1024 * 1024));
    const memAvailMb = Math.round(os.freemem() / (1024 * 1024));
    return { memAvailMb, memTotalMb, swapUsedMb: 0, swapTotalMb: 0, swapPct: 0 };
  }
}

function readRootDiskInfo(): { ok: boolean; usedPct: number; availGb: string; totalGb: string } {
  const df = runCmdSafe("df", ["-Pk", "/"], 3500);
  if (!df.ok) return { ok: false, usedPct: 0, availGb: "?", totalGb: "?" };
  const line = df.out.split("\n")[1] ?? "";
  const parts = line.trim().split(/\s+/);
  // Filesystem 1024-blocks Used Available Capacity Mounted
  const totalKb = Number(parts[1] ?? 0);
  const availKb = Number(parts[3] ?? 0);
  const pctStr = String(parts[4] ?? "0%").replace("%", "");
  const usedPct = Number.isFinite(Number(pctStr)) ? Number(pctStr) : 0;
  const totalGb = totalKb > 0 ? `${Math.round(totalKb / (1024 * 1024))} GB` : "?";
  const availGb = availKb > 0 ? `${Math.round(availKb / (1024 * 1024))} GB` : "?";
  return { ok: usedPct < DISK_MAX_PCT, usedPct, availGb, totalGb };
}

export async function collectVpsHealthSnapshot(): Promise<{
  checks: VpsHealthCheckItem[];
  metrics: VpsHealthMetrics;
  checkedAt: Date;
}> {
  const port = String(process.env.PORT || "3001").trim() || "3001";
  const [xboardHttp, mediaHttp, shopHttp] = await Promise.all([
    probeLocalHttp("http://127.0.0.1:7001/", { acceptBelow500: false }),
    probeLocalHttp("http://127.0.0.1:7002/", { acceptBelow500: true }),
    probeLocalHttp(`http://127.0.0.1:${port}/api/health`, {
      acceptBelow500: false,
      expectBodySubstr: '"status":"ok"',
    }),
  ]);

  const mem = readMemoryInfo();
  const disk = readRootDiskInfo();
  const cpuCores = Math.max(1, os.cpus().length);
  const load5 = Number(os.loadavg()[1].toFixed(2));
  const loadLimit = cpuCores * 2;
  const fail2banBanned = readFail2banBannedCount();

  const checks: VpsHealthCheckItem[] = [
    { id: "svc_docker", label: "机场容器引擎 (Docker)", ...checkSystemdUnit("docker") },
    { id: "vpn_xboard_container", label: "机场主容器 (naifuair-xboard)", ...checkDockerContainer("naifuair-xboard-xboard-1") },
    { id: "vpn_xboard_http", label: "机场面板端口 (7001)", ...xboardHttp },
    { id: "vpn_media_service", label: "机场媒体服务 (naifuair-media)", ...checkSystemdUnit("naifuair-media") },
    { id: "vpn_media_http", label: "机场媒体端口 (7002)", ...mediaHttp },
    { id: "svc_nginx", label: "Nginx 反向代理", ...checkSystemdUnit("nginx") },
    { id: "svc_fail2ban", label: "Fail2ban SSH 防护", ...checkSystemdUnit("fail2ban") },
    { id: "shop_health", label: "Jianlian 商城健康接口", ...shopHttp },
    {
      id: "vps_memory",
      label: "VPS 可用内存",
      ok: mem.memAvailMb >= MEM_MIN_MB,
      detail: `可用 ${mem.memAvailMb} / ${mem.memTotalMb} MB`,
    },
    ...(mem.swapTotalMb > 0
      ? [
          {
            id: "vps_swap",
            label: "VPS Swap 使用率",
            ok: mem.swapPct < SWAP_MAX_PCT,
            detail: `已用 ${mem.swapPct}%`,
          },
        ]
      : []),
    {
      id: "vps_load",
      label: "VPS 5分钟负载",
      ok: load5 < loadLimit,
      detail: `load5=${load5} (阈值 <${loadLimit})`,
    },
    {
      id: "vps_disk",
      label: "VPS 根分区磁盘",
      ok: disk.ok,
      detail: `已用 ${disk.usedPct}%`,
    },
  ];

  const metrics: VpsHealthMetrics = {
    uptimeSeconds: os.uptime(),
    cpuCores,
    load5,
    loadLimit,
    memAvailMb: mem.memAvailMb,
    memTotalMb: mem.memTotalMb,
    memMinMb: MEM_MIN_MB,
    swapUsedMb: mem.swapUsedMb,
    swapTotalMb: mem.swapTotalMb,
    swapPct: mem.swapPct,
    swapMaxPct: SWAP_MAX_PCT,
    diskUsedPct: disk.usedPct,
    diskAvailGb: disk.availGb,
    diskTotalGb: disk.totalGb,
    diskMaxPct: DISK_MAX_PCT,
    fail2banBanned,
  };

  return { checks, metrics, checkedAt: new Date() };
}

export async function queryVpsStatusForTelegram(): Promise<{
  html: string;
  allHealthy: boolean;
}> {
  const snapshot = await collectVpsHealthSnapshot();
  const html = formatVpsMonitorStatusHtml({
    title: "🖥️ <b>【VPS &amp; 机场实时状态面板】</b>",
    checks: snapshot.checks,
    metrics: snapshot.metrics,
    checkedAt: snapshot.checkedAt,
    footerNote: "每 2 分钟自动巡检 · 异常自动告警",
  });
  return {
    html,
    allHealthy: snapshot.checks.every((c) => c.ok),
  };
}
