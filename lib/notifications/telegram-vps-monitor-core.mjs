/**
 * Pure formatters for VPS, NaifuAir VPN/airport, and Jianlian Shop Telegram status cards.
 * Uses Telegram structured HTML `<blockquote>` sections and avoids raw `127.0.0.1:PORT`
 * strings so Telegram clients never render ugly purple clickable dead links.
 */

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * @param {Date | number | string} [input]
 * @returns {string}
 */
export function formatBeijingTime(input) {
  const date = input instanceof Date ? input : new Date(input ?? Date.now());
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/**
 * @param {number} seconds
 * @returns {string}
 */
export function formatUptimeZh(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const mins = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days}天 ${hours}小时`;
  if (hours > 0) return `${hours}小时 ${mins}分`;
  return `${Math.max(1, mins)}分钟`;
}

/**
 * @param {number} mb
 * @returns {string}
 */
function mbToGbText(mb) {
  const gb = Number(mb) / 1024;
  if (!Number.isFinite(gb) || gb < 0) return "0.00";
  return gb >= 10 ? gb.toFixed(1) : gb.toFixed(2);
}

/**
 * @param {boolean} ok
 * @returns {string}
 */
function dot(ok) {
  return ok ? "🟢" : "🔴";
}

/**
 * Renders the unified structured HTML dashboard card for VPS + NaifuAir VPN + Shop status.
 *
 * @param {{
 *   title?: string;
 *   checks: Array<{ id: string; label: string; ok: boolean; detail: string }>;
 *   metrics: {
 *     uptimeSeconds: number;
 *     cpuCores: number;
 *     load5: number;
 *     loadLimit: number;
 *     memAvailMb: number;
 *     memTotalMb: number;
 *     memMinMb: number;
 *     swapUsedMb: number;
 *     swapTotalMb: number;
 *     swapPct: number;
 *     swapMaxPct: number;
 *     diskUsedPct: number;
 *     diskAvailGb: string;
 *     diskTotalGb: string;
 *     diskMaxPct: number;
 *     fail2banBanned?: number | null;
 *   };
 *   checkedAt?: Date | number | string;
 *   footerNote?: string;
 * }} input
 * @returns {string}
 */
export function formatVpsMonitorStatusHtml(input) {
  const checks = Array.isArray(input?.checks) ? input.checks : [];
  const metrics = input?.metrics ?? {};
  const byId = new Map(checks.map((c) => [c.id, c]));

  const totalCount = checks.length;
  const okCount = checks.filter((c) => c.ok).length;
  const failCount = totalCount - okCount;

  const docker = byId.get("svc_docker");
  const xboardCtn = byId.get("vpn_xboard_container");
  const xboardHttp = byId.get("vpn_xboard_http");
  const mediaSvc = byId.get("vpn_media_service");
  const mediaHttp = byId.get("vpn_media_http");
  const nginx = byId.get("svc_nginx");
  const fail2ban = byId.get("svc_fail2ban");
  const shop = byId.get("shop_health");
  const memCheck = byId.get("vps_memory");
  const swapCheck = byId.get("vps_swap");
  const loadCheck = byId.get("vps_load");
  const diskCheck = byId.get("vps_disk");

  const xboardOk = Boolean(xboardCtn?.ok && xboardHttp?.ok);
  const mediaOk = Boolean(mediaSvc?.ok && mediaHttp?.ok);

  const f2bBannedText =
    typeof metrics.fail2banBanned === "number" && Number.isFinite(metrics.fail2banBanned)
      ? ` · 已封 <code>${metrics.fail2banBanned}</code> 个IP`
      : "";

  const memAvailPct =
    metrics.memTotalMb > 0 ? Math.round((metrics.memAvailMb / metrics.memTotalMb) * 100) : 0;

  const headline = input?.title || "🖥️ <b>【VPS &amp; 机场状态面板】</b>";
  const summaryLine =
    failCount === 0
      ? `🟢 <b>全部正常（${okCount}/${totalCount}）</b> · 运行 <code>${escapeHtml(formatUptimeZh(metrics.uptimeSeconds ?? 0))}</code>`
      : `🚨 <b>发现 ${failCount} 项异常（正常 ${okCount}/${totalCount}）</b> · 运行 <code>${escapeHtml(formatUptimeZh(metrics.uptimeSeconds ?? 0))}</code>`;

  const vpnBlock = [
    `<b>📡 机场 / VPN 服务</b>`,
    `${dot(Boolean(docker?.ok))} Docker 引擎 · <code>${escapeHtml(docker?.detail || "unknown")}</code>`,
    `${dot(xboardOk)} Xboard 面板 · <code>${escapeHtml(xboardCtn?.detail || "unknown")}</code> · 端口 7001 (<code>${escapeHtml(xboardHttp?.detail || "N/A")}</code>)`,
    `${dot(mediaOk)} NaifuAir 媒体 · <code>${escapeHtml(mediaSvc?.detail || "unknown")}</code> · 端口 7002 (<code>${escapeHtml(mediaHttp?.detail || "N/A")}</code>)`,
  ].join("\n");

  const infraBlock = [
    `<b>🌐 商城与安全防护</b>`,
    `${dot(Boolean(nginx?.ok))} Nginx 反代 · <code>${escapeHtml(nginx?.detail || "unknown")}</code>`,
    `${dot(Boolean(shop?.ok))} Jianlian 商城 · <code>${escapeHtml(shop?.detail || "unknown")}</code>`,
    `${dot(Boolean(fail2ban?.ok))} Fail2ban SSH · <code>${escapeHtml(fail2ban?.detail || "unknown")}</code>${f2bBannedText}`,
  ].join("\n");

  const resourceLines = [
    `<b>📊 服务器资源（${metrics.cpuCores ?? 2} 核 · ${mbToGbText(metrics.memTotalMb ?? 0)} GB）</b>`,
    `${dot(Boolean(memCheck?.ok ?? true))} 内存可用：<code>${mbToGbText(metrics.memAvailMb ?? 0)} / ${mbToGbText(metrics.memTotalMb ?? 0)} GB</code>（${memAvailPct}%）`,
  ];

  if ((metrics.swapTotalMb ?? 0) > 0) {
    resourceLines.push(
      `${dot(Boolean(swapCheck?.ok ?? true))} Swap：<code>${metrics.swapPct ?? 0}%</code>（${mbToGbText(metrics.swapUsedMb ?? 0)} / ${mbToGbText(metrics.swapTotalMb ?? 0)} GB）`
    );
  }

  resourceLines.push(
    `${dot(Boolean(loadCheck?.ok ?? true))} 5分钟负载：<code>${Number(metrics.load5 ?? 0).toFixed(2)}</code>（阈值 &lt;${metrics.loadLimit ?? 4}）`,
    `${dot(Boolean(diskCheck?.ok ?? true))} 根分区磁盘：<code>${metrics.diskUsedPct ?? 0}%</code>（可用 ${escapeHtml(metrics.diskAvailGb || "?")} / ${escapeHtml(metrics.diskTotalGb || "?")}）`
  );

  const footer = input?.footerNote || "每 2 分钟自动巡检 · 异常自动告警";

  return [
    headline,
    summaryLine,
    "",
    `<blockquote>${vpnBlock}</blockquote>`,
    "",
    `<blockquote>${infraBlock}</blockquote>`,
    "",
    `<blockquote>${resourceLines.join("\n")}</blockquote>`,
    "",
    `⏱ ${escapeHtml(formatBeijingTime(input?.checkedAt))} (GMT+8) · ${escapeHtml(footer)}`,
  ].join("\n");
}

/**
 * Renders a concise structured HTML alert card when one or more checks fail consecutively.
 *
 * @param {{
 *   items: Array<{ label: string; detail: string; consecutiveFails: number }>;
 *   uptimeSeconds?: number;
 *   checkedAt?: Date | number | string;
 * }} input
 * @returns {string}
 */
export function formatVpsMonitorAlertHtml(input) {
  const items = Array.isArray(input?.items) ? input.items : [];
  const rows = items.map(
    (item) =>
      `🔴 <b>${escapeHtml(item.label)}</b>\n    状态：<code>${escapeHtml(item.detail)}</code>（连续异常 ${item.consecutiveFails} 次）`
  );
  const uptimeSuffix =
    typeof input?.uptimeSeconds === "number"
      ? ` · 主机已运行 <code>${escapeHtml(formatUptimeZh(input.uptimeSeconds))}</code>`
      : "";

  return [
    `🚨 <b>【VPS &amp; 机场异常告警】</b>`,
    `发现 <b>${items.length}</b> 项服务或资源异常${uptimeSuffix}`,
    "",
    `<blockquote>${rows.join("\n")}</blockquote>`,
    "",
    `💡 可点击底部 <b>🖥️ 服务器监控</b> 查看完整面板`,
    `⏱ ${escapeHtml(formatBeijingTime(input?.checkedAt))} (GMT+8)`,
  ].join("\n");
}

/**
 * Renders a concise structured HTML recovery card when previously alerting checks return to normal.
 *
 * @param {{
 *   items: Array<{ label: string; detail: string; downMinutes: number }>;
 *   checkedAt?: Date | number | string;
 * }} input
 * @returns {string}
 */
export function formatVpsMonitorRecoveryHtml(input) {
  const items = Array.isArray(input?.items) ? input.items : [];
  const rows = items.map(
    (item) =>
      `🟢 <b>${escapeHtml(item.label)}</b> · <code>${escapeHtml(item.detail)}</code>（恢复耗时约 ${item.downMinutes} 分钟）`
  );

  return [
    `✅ <b>【VPS &amp; 机场服务已恢复】</b>`,
    `以下 <b>${items.length}</b> 项监控已恢复正常：`,
    "",
    `<blockquote>${rows.join("\n")}</blockquote>`,
    "",
    `⏱ ${escapeHtml(formatBeijingTime(input?.checkedAt))} (GMT+8)`,
  ].join("\n");
}
