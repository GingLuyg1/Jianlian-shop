#!/usr/bin/env node
/**
 * Unified Serial Supplier Stock Audit & Online Status Sync Runner.
 *
 * Replaces concurrent thundering-herd supplier timers with a single serial
 * schedule (default daily 12:00 Asia/Shanghai) so fast and slow suppliers
 * never contend for network/Supabase connections, and sends one concise
 * Telegram summary when finished.
 *
 * Usage:
 *   node scripts/ops/run-unified-supplier-stock-audit.mjs
 *   node scripts/ops/run-unified-supplier-stock-audit.mjs --only=didipifa,xingxuan
 *   node scripts/ops/run-unified-supplier-stock-audit.mjs --no-telegram
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import {
  formatTelegramNotificationMessage,
  sendTelegramHtmlMessage,
} from "../../lib/notifications/telegram-core.mjs";

const DEFAULT_AUDIT_STATE_PATH = "/var/lib/jianlian/last-unified-stock-audit.json";
const DEFAULT_TELEGRAM_TIMEOUT_MS = 15_000;
const DEFAULT_RESEND_ENDPOINT = "https://api.resend.com/emails";
const DEFAULT_RESEND_TIMEOUT_MS = 15_000;

export const UNIFIED_SUPPLIER_ORDER = Object.freeze([
  { key: "didipifa", label: "滴滴批发网", timeoutMs: 6 * 60_000 },
  { key: "xingxuan", label: "星选", timeoutMs: 3 * 60_000 },
  { key: "xiamuid", label: "下木", timeoutMs: 5 * 60_000 },
  { key: "tigeracc", label: "老虎网", timeoutMs: 8 * 60_000 },
  { key: "fivemail", label: "5mail 接码", timeoutMs: 4 * 60_000 },
  { key: "simcardhome", label: "国际 SIM 卡", timeoutMs: 6 * 60_000 },
  { key: "fivesim", label: "5SIM 全球接码", timeoutMs: 8 * 60_000 },
  { key: "bitrefill", label: "Bitrefill 礼品卡", timeoutMs: 30 * 60_000 },
]);

export const DEFAULT_FAILED_SUPPLIER_RETRY_COOLDOWN_MS = 60_000;

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

function tryExtractLastJsonObject(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  const startIndices = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === "{") startIndices.push(i);
  }
  for (let i = startIndices.length - 1; i >= 0; i--) {
    const candidate = raw.slice(startIndices[i]);
    const end = candidate.lastIndexOf("}");
    if (end <= 0) continue;
    try {
      const parsed = JSON.parse(candidate.slice(0, end + 1));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      // continue searching backwards
    }
  }
  return null;
}

function parseLooseKeyValueObject(text) {
  const raw = String(text ?? "");
  const out = {};
  for (const match of raw.matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(-?\d+)/g)) {
    out[match[1]] = Number(match[2]);
  }
  return Object.keys(out).length ? out : null;
}

export function formatDurationCompact(ms) {
  const sec = Math.max(0, Math.round(Number(ms || 0) / 1000));
  if (sec < 60) return `${sec}秒`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem > 0 ? `${min}分${rem}秒` : `${min}分`;
}

export function parseSupplierOutputSummary(key, stdout, stderr) {
  const json = tryExtractLastJsonObject(stdout);
  const kv = json ?? parseLooseKeyValueObject(stdout);

  if (key === "didipifa" && kv) {
    const updated = kv.SKUS_UPDATED ?? 0;
    const active = kv.PRIMARY_ACTIVE ?? 0;
    const failover = kv.FAILOVER_ACTIVE ?? 0;
    const soldOut = kv.SOLD_OUT_TOTAL ?? kv.SOLD_OUT ?? 0;
    const missing = kv.UPSTREAM_MISSING ?? 0;
    const missingNote = missing > 0 ? `，上游下架 ${missing}` : "";
    return `更新 ${updated} 规格（在售 ${active + failover} / 售罄 ${soldOut}${missingNote}）`;
  }
  if ((key === "xingxuan" || key === "xiamuid" || key === "tigeracc") && kv) {
    const skus = kv.updatedSkus ?? 0;
    const prods = kv.updatedProducts ?? 0;
    const soldOut = kv.markedSoldOut ?? 0;
    const restored = kv.restoredActive ?? 0;
    const trackPrice = key === "xiamuid" || key === "tigeracc";
    const priceChanged = trackPrice ? Number(kv.priceChanged ?? 0) : 0;
    const priceAlertCount = trackPrice ? Number(kv.priceAlertCount ?? 0) : 0;
    const statusNote = soldOut || restored ? `，售罄 ${soldOut} / 恢复 ${restored}` : "";
    const priceNote = priceChanged > 0 ? `，底价变动 ${priceChanged}` : "";
    const alertNote = priceAlertCount > 0 ? `，⚠️底价超限 ${priceAlertCount}` : "";
    return `更新 ${skus} 规格、${prods} 商品${statusNote}${priceNote}${alertNote}`;
  }
  if (key === "kuajingzy" && kv) {
    const updated = kv.SKUS_UPDATED ?? 0;
    const restored = kv.PRODUCTS_RESTORED_ACTIVE ?? 0;
    const soldOut = kv.PRODUCTS_MARKED_SOLD_OUT ?? 0;
    const missing = kv.MISSING_IN_CATALOG ?? 0;
    const missingNote = missing > 0 ? `，上游缺失 ${missing}` : "";
    return `更新 ${updated} 规格（恢复在售 ${restored} / 售罄 ${soldOut}${missingNote}）`;
  }
  if (key === "bitrefill" && kv) {
    const checked = kv.checked ?? 0;
    const changed = kv.changed ?? 0;
    const missing = kv.missingPackages ?? 0;
    const missingNote = missing > 0 ? `，下架面值 ${missing}` : "";
    return `检查 ${checked} 规格，变更 ${changed}${missingNote}`;
  }
  if (key === "fivemail" && kv) {
    const checked = kv.checked ?? 0;
    const updated = kv.updated ?? 0;
    const soldOut = kv.markedSoldOut ?? 0;
    const restored = kv.restoredActive ?? 0;
    const statusNote = soldOut || restored ? `（售罄 ${soldOut} / 恢复 ${restored}）` : "";
    return `检查 ${checked} 项，更新 ${updated}${statusNote}`;
  }
  if (key === "fivesim" && kv) {
    const checked = kv.checked ?? 0;
    const available = kv.available ?? 0;
    return `检查 ${checked} 应用，可用 ${available}`;
  }
  if (key === "simcardhome" && kv) {
    const scanned = kv.scannedProductsCount ?? 0;
    const applied = kv.appliedStockCount ?? 0;
    const low = kv.lowCount ?? 0;
    return `检查 ${scanned} 商品，状态更新 ${applied}，低库存 ${low}`;
  }

  const errLine = String(stderr || stdout || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-1)[0];
  return errLine ? errLine.slice(0, 140) : "已完成";
}

function summarizeErrorReason(stderr, stdout, fallbackMessage) {
  const errLines = String(stderr ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (errLines.length) {
    const picked = errLines[errLines.length - 1];
    if (/aborted due to timeout|ETIMEDOUT|timeout/i.test(picked)) return "上游接口超时";
    return picked.slice(0, 120);
  }
  const parsedJson = tryExtractLastJsonObject(stdout);
  const parsedObj = parsedJson ?? parseLooseKeyValueObject(stdout);
  if (parsedObj) {
    const failedCount = parsedObj.SKUS_FAILED ?? parsedObj.failures ?? parsedObj.missing ?? null;
    const rateLimited = typeof parsedObj.rateLimited === "number" ? parsedObj.rateLimited : 0;
    const missingPackages = typeof parsedObj.missingPackages === "number" ? parsedObj.missingPackages : 0;
    if (typeof failedCount === "number" && failedCount > 0) {
      const extras = [];
      if (rateLimited > 0) extras.push(`限流 ${rateLimited}`);
      if (missingPackages > 0) extras.push(`下架面值 ${missingPackages}`);
      return extras.length
        ? `部分更新失败（${failedCount} 项：${extras.join("，")}）`
        : `部分更新失败（${failedCount} 项）`;
    }
    if (rateLimited > 0) {
      return `上游限流（${rateLimited} 项）`;
    }
    if (typeof parsedObj.error === "string" && parsedObj.error.trim()) {
      return parsedObj.error.trim().slice(0, 120);
    }
  }
  const outLines = String(stdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && line !== "{" && line !== "}");
  const picked = outLines[outLines.length - 1] || String(fallbackMessage || "执行失败");
  if (/aborted due to timeout|ETIMEDOUT|timeout/i.test(picked)) {
    return "上游接口超时";
  }
  return picked.slice(0, 120);
}

export async function runUnifiedSupplierStockAudit({
  suppliers = UNIFIED_SUPPLIER_ORDER,
  executeSupplier,
  delayMs = 2_000,
  retryFailed = true,
  retryCooldownMs = DEFAULT_FAILED_SUPPLIER_RETRY_COOLDOWN_MS,
  now = () => Date.now(),
}) {
  const startedAt = now();
  const results = [];

  async function runOne(item, attempt) {
    const stepStart = now();
    try {
      const execResult = await executeSupplier(item, attempt);
      const durationMs = Math.max(0, now() - stepStart);
      const ok = Boolean(execResult?.ok);
      const summary = ok
        ? parseSupplierOutputSummary(item.key, execResult.stdout, execResult.stderr)
        : summarizeErrorReason(execResult?.stderr, execResult?.stdout, execResult?.error);
      return {
        key: item.key,
        label: item.label,
        ok,
        exitCode: execResult?.exitCode ?? (ok ? 0 : 1),
        durationMs,
        summary,
        attempts: attempt,
        recoveredOnRetry: false,
      };
    } catch (error) {
      const durationMs = Math.max(0, now() - stepStart);
      return {
        key: item.key,
        label: item.label,
        ok: false,
        exitCode: 1,
        durationMs,
        summary: summarizeErrorReason("", "", error instanceof Error ? error.message : String(error)),
        attempts: attempt,
        recoveredOnRetry: false,
      };
    }
  }

  for (let i = 0; i < suppliers.length; i++) {
    results.push(await runOne(suppliers[i], 1));
    if (delayMs > 0 && i < suppliers.length - 1) {
      await delay(delayMs);
    }
  }

  // 异常应对政策：第一轮有失败项（如上游超时、429 限流、瞬时 5xx）时，
  // 冷却一段窗口后仅针对失败供应商自动串行补跑第 2 轮，尽量当场自愈。
  let retriedCount = 0;
  let recoveredCount = 0;
  if (retryFailed) {
    const failedIndices = results
      .map((r, idx) => (!r.ok ? idx : -1))
      .filter((idx) => idx >= 0);

    if (failedIndices.length > 0) {
      if (retryCooldownMs > 0) {
        await delay(retryCooldownMs);
      }
      for (let j = 0; j < failedIndices.length; j++) {
        const idx = failedIndices[j];
        const firstResult = results[idx];
        const item = suppliers[idx];
        retriedCount += 1;
        const secondResult = await runOne(item, 2);
        results[idx] = {
          ...secondResult,
          durationMs: firstResult.durationMs + secondResult.durationMs,
          attempts: 2,
          firstAttemptError: firstResult.summary,
          recoveredOnRetry: secondResult.ok,
        };
        if (secondResult.ok) {
          recoveredCount += 1;
        }
        if (delayMs > 0 && j < failedIndices.length - 1) {
          await delay(delayMs);
        }
      }
    }
  }

  const passedCount = results.filter((r) => r.ok).length;
  const failedCount = results.length - passedCount;
  return {
    ok: failedCount === 0,
    totalCount: results.length,
    passedCount,
    failedCount,
    retriedCount,
    recoveredCount,
    durationMs: Math.max(0, now() - startedAt),
    results,
  };
}

const NOTABLE_CHANGE_PATTERN = /(?:售罄|恢复|上游下架|状态更新|调价|变更)\s*[1-9]\d*/;

export function hasSupplierAuditNotableChanges(summary) {
  if (!summary || summary.ok === false || Number(summary.failedCount ?? 0) > 0) {
    return true;
  }
  const results = Array.isArray(summary.results) ? summary.results : [];
  return results.some((r) => !r?.ok || NOTABLE_CHANGE_PATTERN.test(String(r?.summary ?? "")));
}

export function buildUnifiedAuditTelegramAlert(summary, timestamp = new Date(), options = {}) {
  const scheduleLabel =
    typeof options?.scheduleLabel === "string" && options.scheduleLabel.trim()
      ? options.scheduleLabel.trim()
      : "12:00 统一巡检";
  const allOk = summary.failedCount === 0;
  const sortedResults = [
    ...summary.results.filter((r) => !r.ok),
    ...summary.results.filter((r) => r.ok),
  ];

  const details = sortedResults.map((r) => {
    const retryTag = r.recoveredOnRetry
      ? "｜二次重试恢复"
      : !r.ok && Number(r.attempts ?? 1) >= 2
        ? "｜已自动重试2次仍失败"
        : "";
    return {
      label: `${r.ok ? "✅" : "❌"} ${r.label}`,
      value: `${r.summary}${retryTag}（${formatDurationCompact(r.durationMs)}）`,
    };
  });
  if (Number(summary.retriedCount ?? 0) > 0) {
    details.push({
      label: "自动补跑",
      value: `触发 ${summary.retriedCount} 家，自愈恢复 ${summary.recoveredCount ?? 0} 家`,
    });
  }
  details.push({
    label: "总耗时",
    value: formatDurationCompact(summary.durationMs),
  });

  const hasRecovered = allOk && Number(summary.recoveredCount ?? 0) > 0;
  const hasRetriedFailures = !allOk && sortedResults.some((r) => !r.ok && Number(r.attempts ?? 1) >= 2);

  return {
    type: "admin_alert",
    severity: allOk ? "info" : "warning",
    category: "",
    title: allOk
      ? hasRecovered
        ? `供应商库存 ${scheduleLabel}完成（${summary.passedCount}/${summary.totalCount} 正常，含 ${summary.recoveredCount} 家二次重试恢复）`
        : `供应商库存 ${scheduleLabel}完成（${summary.passedCount}/${summary.totalCount} 正常）`
      : `供应商库存 ${scheduleLabel}异常（失败 ${summary.failedCount}/${summary.totalCount}）`,
    details,
    actionHint: allOk
      ? undefined
      : hasRetriedFailures
        ? "异常供应商已自动冷却二次重试仍失败，未完成本次库存更新，请关注上游接口状态或稍后手动重跑。"
        : "异常供应商未完成本次库存更新，请在服务器查看日志或稍后重跑。",
    timestamp,
  };
}

function defaultExecuteSupplier(item, runnerPath) {
  return new Promise((resolve) => {
    const useProdRunner = Boolean(runnerPath && fs.existsSync(runnerPath));
    const cmd = useProdRunner ? runnerPath : process.execPath;
    const args = useProdRunner
      ? [item.key]
      : item.key === "simcardhome"
        ? [path.resolve("scripts/ops/monitor-simcardhome-stock.mjs"), "--scope=all", "--apply-stock"]
        : ["didipifa", "kuajingzy", "xingxuan", "xiamuid", "tigeracc"].includes(item.key)
          ? [path.resolve(`scripts/ops/sync-${item.key}-stock-snapshots.mjs`)]
          : [path.resolve("scripts/ops/supplier-stock-round.ts"), item.key];

    execFile(
      cmd,
      args,
      {
        timeout: item.timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        env: process.env,
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ ok: true, exitCode: 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
          return;
        }
        resolve({
          ok: false,
          exitCode: typeof error.code === "number" ? error.code : 1,
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
          error: error.killed ? `TIMEOUT (${item.timeoutMs}ms)` : error.message,
        });
      }
    );
  });
}

export function postJsonOverIpv4(url, { method = "POST", headers = {}, body = "", timeoutMs = DEFAULT_TELEGRAM_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const transport = parsed.protocol === "http:" ? http : https;
    const payloadBuffer = Buffer.from(body, "utf8");
    let settled = false;
    const finish = (err, res) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(res);
    };
    const req = transport.request(
      parsed,
      {
        method,
        family: 4,
        headers: {
          ...headers,
          "content-length": String(payloadBuffer.byteLength),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        let totalBytes = 0;
        res.on("data", (chunk) => {
          totalBytes += chunk.byteLength;
          if (totalBytes <= 64 * 1024) {
            chunks.push(chunk);
          }
        });
        res.on("end", () => {
          finish(null, {
            status: res.statusCode ?? 0,
            bodyText: Buffer.concat(chunks).toString("utf8"),
          });
        });
        res.on("error", (err) => finish(err));
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error(`IPv4 request timed out after ${timeoutMs}ms`));
    });
    req.on("error", (err) => finish(err));
    req.write(payloadBuffer);
    req.end();
  });
}

function maskEmailAddress(email) {
  const trimmed = String(email ?? "").trim();
  const at = trimmed.indexOf("@");
  if (at <= 0) return "";
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
}

async function resolveFallbackAlertEmail(env, fetchImpl = globalThis.fetch) {
  const direct = String(
    env.ADMIN_ALERT_EMAIL || env.ALERT_EMAIL || env.SUPPORT_EMAIL || ""
  ).trim();
  if (direct && direct.includes("@")) return direct;

  const supabaseUrl = String(env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const serviceKey = String(
    env.SUPABASE_SERVICE_ROLE_KEY
      || env.SUPABASE_SERVICE_ROLE
      || env.SUPABASE_SECRET_KEY
      || env.SUPABASE_SECRET
      || env.SUPABASE_SERVICE_KEY
      || ""
  ).trim();
  if (!supabaseUrl || !serviceKey || typeof fetchImpl !== "function") return "";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchImpl(
      `${supabaseUrl}/rest/v1/site_settings?setting_key=eq.support_email&select=setting_value&limit=1`,
      {
        headers: {
          apikey: serviceKey,
          authorization: `Bearer ${serviceKey}`,
          accept: "application/json",
        },
        signal: controller.signal,
      }
    );
    if (!res.ok) return "";
    const rows = await res.json().catch(() => null);
    if (!Array.isArray(rows) || !rows.length) return "";
    const raw = rows[0]?.setting_value;
    const unwrapped = raw && typeof raw === "object" && "value" in raw ? raw.value : raw;
    const candidate = String(unwrapped ?? "").trim();
    return candidate.includes("@") ? candidate : "";
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

async function sendFallbackResendEmail({
  resendApiKey,
  emailFrom,
  recipient,
  alert,
  telegramError,
  fetchImpl = globalThis.fetch,
  ipv4FallbackImpl = postJsonOverIpv4,
  resendEndpoint = DEFAULT_RESEND_ENDPOINT,
  timeoutMs = DEFAULT_RESEND_TIMEOUT_MS,
}) {
  const subject = `【Telegram 推送异常备用通知】${alert.title}`;
  const detailLines = (alert.details || []).map((item) => `• ${item.label}：${item.value}`);
  const textParts = [
    alert.title,
    "",
    ...detailLines,
    ...(alert.actionHint ? ["", `处理建议：${alert.actionHint}`] : []),
    "",
    `说明：本次 Telegram 推送在重试与 IPv4 备用直连后仍未成功（${telegramError || "unknown"}），已自动启用邮件备用通道补发。`,
  ];
  const html = [
    `<h3 style="margin:0 0 12px 0;">${alert.title}</h3>`,
    `<ul style="padding-left:18px;line-height:1.7;">`,
    ...detailLines.map((line) => `<li>${line.replace(/^•\s*/, "")}</li>`),
    `</ul>`,
    alert.actionHint ? `<p><strong>处理建议：</strong>${alert.actionHint}</p>` : "",
    `<p style="color:#666;font-size:12px;">说明：本次 Telegram 推送失败（${telegramError || "unknown"}），系统已自动切换至 Resend 备用邮件通道送达。</p>`,
  ].join("");

  const headers = {
    "content-type": "application/json",
    authorization: `Bearer ${resendApiKey}`,
  };
  const body = JSON.stringify({
    from: emailFrom,
    to: [recipient],
    subject,
    text: textParts.join("\n"),
    html,
  });

  if (typeof fetchImpl === "function") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(resendEndpoint, {
        method: "POST",
        headers,
        body,
        signal: controller.signal,
      });
      if (response.ok) {
        return { ok: true, status: response.status, mode: "resend-fetch" };
      }
      const errText = await response.text().catch(() => "");
      return { ok: false, status: response.status, error: `Resend HTTP ${response.status} ${errText.slice(0, 120)}`.trim() };
    } catch (error) {
      if (typeof ipv4FallbackImpl === "function") {
        try {
          const fallback = await ipv4FallbackImpl(resendEndpoint, { method: "POST", headers, body, timeoutMs });
          if (fallback.status >= 200 && fallback.status < 300) {
            return { ok: true, status: fallback.status, mode: "resend-ipv4" };
          }
          return { ok: false, status: fallback.status, error: `Resend IPv4 HTTP ${fallback.status}` };
        } catch (fallbackErr) {
          return { ok: false, error: fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr) };
        }
      }
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, error: "fetch unavailable" };
}

function persistAuditSummarySnapshot(summary, statePath = DEFAULT_AUDIT_STATE_PATH) {
  if (!statePath) return false;
  try {
    const dir = path.dirname(statePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${statePath}.tmp.${process.pid}`;
    const payload = JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        ...summary,
      },
      null,
      2
    );
    fs.writeFileSync(tmpPath, `${payload}\n`, { mode: 0o600 });
    fs.renameSync(tmpPath, statePath);
    return true;
  } catch {
    return false;
  }
}

export async function deliverUnifiedAuditNotifications({
  summary,
  env = {},
  statePath = DEFAULT_AUDIT_STATE_PATH,
  scheduleLabel = "12:00 统一巡检",
  telegramOnChangeOnly = false,
  telegramTimeoutMs = DEFAULT_TELEGRAM_TIMEOUT_MS,
  telegramMaxAttempts = 3,
  telegramRetryDelayMs = 2_000,
  fetchImpl = globalThis.fetch,
  ipv4FallbackImpl = postJsonOverIpv4,
  sleepImpl,
  sendTelegramImpl = sendTelegramHtmlMessage,
  resendEndpoint = DEFAULT_RESEND_ENDPOINT,
}) {
  if (telegramOnChangeOnly && !hasSupplierAuditNotableChanges(summary)) {
    summary.telegramSent = false;
    summary.telegramSkippedReason = "no_notable_changes";
    summary.stateSnapshotSaved = persistAuditSummarySnapshot(summary, statePath);
    return summary;
  }

  const alert = buildUnifiedAuditTelegramAlert(summary, new Date(), { scheduleLabel });
  const chatId = String(env.TELEGRAM_ADMIN_CHAT_ID || "").trim();
  const botToken = String(env.TELEGRAM_BOT_TOKEN || "").trim();
  const relayUrl = String(env.TELEGRAM_BOT_RELAY_URL || "").trim();

  if (chatId && (botToken || relayUrl)) {
    const html = formatTelegramNotificationMessage(alert);
    const sent = await sendTelegramImpl({
      botToken,
      chatId,
      html,
      apiBaseUrl: String(env.TELEGRAM_API_BASE_URL || "").trim(),
      relayUrl,
      relaySecret: String(env.TELEGRAM_BOT_RELAY_SECRET || "").trim(),
      timeoutMs: telegramTimeoutMs,
      maxAttempts: telegramMaxAttempts,
      retryDelayMs: telegramRetryDelayMs,
      fetchImpl,
      ipv4FallbackImpl,
      sleepImpl,
    });
    summary.telegramSent = Boolean(sent.ok);
    if (sent.mode) summary.telegramMode = sent.mode;
    if (sent.attempts) summary.telegramAttempts = sent.attempts;
    if (!sent.ok) {
      summary.telegramError = sent.error || "TELEGRAM_SEND_FAILED";
    }
  }

  if (summary.telegramSent === false) {
    const resendApiKey = String(env.RESEND_API_KEY || "").trim();
    const emailFrom = String(env.EMAIL_FROM || env.MAIL_FROM || "").trim();
    if (resendApiKey && emailFrom) {
      const recipient = await resolveFallbackAlertEmail(env, fetchImpl);
      if (recipient) {
        const emailRes = await sendFallbackResendEmail({
          resendApiKey,
          emailFrom,
          recipient,
          alert,
          telegramError: summary.telegramError,
          fetchImpl,
          ipv4FallbackImpl,
          resendEndpoint,
        });
        summary.fallbackEmailSent = Boolean(emailRes.ok);
        summary.fallbackEmailRecipient = maskEmailAddress(recipient);
        if (emailRes.mode) summary.fallbackEmailMode = emailRes.mode;
        if (!emailRes.ok) {
          summary.fallbackEmailError = emailRes.error || "FALLBACK_EMAIL_FAILED";
        }
      }
    }
  }

  summary.stateSnapshotSaved = persistAuditSummarySnapshot(summary, statePath);
  return summary;
}

async function runCli() {
  const args = process.argv.slice(2);
  const onlyArg = args.find((a) => a.startsWith("--only="));
  const runnerArg = args.find((a) => a.startsWith("--runner="));
  const labelArg = args.find((a) => a.startsWith("--label="));
  const statePathArg = args.find((a) => a.startsWith("--state-path="));
  const noTelegram = args.includes("--no-telegram");
  const telegramOnChangeOnly = args.includes("--telegram-on-change-only");
  const scheduleLabel = labelArg ? labelArg.slice("--label=".length).trim() || "12:00 统一巡检" : "12:00 统一巡检";
  const statePath = statePathArg
    ? statePathArg.slice("--state-path=".length).trim() || DEFAULT_AUDIT_STATE_PATH
    : DEFAULT_AUDIT_STATE_PATH;
  const runnerPath = runnerArg
    ? runnerArg.slice("--runner=".length)
    : "/usr/local/lib/jianlian-stock-1212/run";

  let suppliers = [...UNIFIED_SUPPLIER_ORDER];
  if (onlyArg) {
    const wanted = new Set(
      onlyArg
        .slice("--only=".length)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );
    suppliers = suppliers.filter((s) => wanted.has(s.key));
    if (!suppliers.length) {
      console.error("[unified-stock-audit] No matching suppliers for --only");
      process.exit(2);
    }
  }

  const summary = await runUnifiedSupplierStockAudit({
    suppliers,
    executeSupplier: (item) => defaultExecuteSupplier(item, runnerPath),
  });

  if (!noTelegram) {
    const env = {
      ...loadEnvFile("/www/jianlian-shop/.env.local"),
      ...loadEnvFile(path.resolve(".env.production.local")),
      ...loadEnvFile(path.resolve(".env.local")),
      ...process.env,
    };
    await deliverUnifiedAuditNotifications({
      summary,
      env,
      statePath,
      scheduleLabel,
      telegramOnChangeOnly,
    });
  } else {
    summary.stateSnapshotSaved = persistAuditSummarySnapshot(summary, statePath);
  }

  console.log(JSON.stringify(summary, null, 2));
  if (!summary.ok) {
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  path.basename(process.argv[1]) === "run-unified-supplier-stock-audit.mjs"
) {
  runCli().catch((err) => {
    console.error("[unified-stock-audit] Fatal:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
