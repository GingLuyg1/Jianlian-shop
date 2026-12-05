import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { NextResponse } from "next/server";

import { getAuthorizedTelegramAdminIds, sendTelegramDirectReply } from "@/lib/notifications/telegram";
import { loadTelegramAiAndModSettings } from "@/lib/notifications/telegram-ai";
import {
  buildDailyBusinessReportForTelegram,
  buildRetryInlineKeyboard,
  runSiteAnomalyCheckForTelegram,
} from "@/lib/notifications/telegram-ops-monitor";
import { verifyInternalSecret } from "@/lib/security/internal-secret";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const STATE_FILE_PATH = "/var/lib/jianlian/telegram-scheduled-state.json";
const ANOMALY_CHECK_INTERVAL_MS = 15 * 60_000;
const ANOMALY_ALERT_COOLDOWN_MS = 60 * 60_000;

type ScheduledState = {
  lastDailyReportDate: string;
  lastAnomalyCheckMs: number;
  lastAlertFingerprint: string;
  lastAlertAtMs: number;
};

let memoryState: ScheduledState = {
  lastDailyReportDate: "",
  lastAnomalyCheckMs: 0,
  lastAlertFingerprint: "",
  lastAlertAtMs: 0,
};

function readScheduledState(): ScheduledState {
  try {
    const raw = readFileSync(STATE_FILE_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<ScheduledState>;
    memoryState = {
      lastDailyReportDate: typeof parsed.lastDailyReportDate === "string" ? parsed.lastDailyReportDate : memoryState.lastDailyReportDate,
      lastAnomalyCheckMs: typeof parsed.lastAnomalyCheckMs === "number" ? parsed.lastAnomalyCheckMs : memoryState.lastAnomalyCheckMs,
      lastAlertFingerprint: typeof parsed.lastAlertFingerprint === "string" ? parsed.lastAlertFingerprint : memoryState.lastAlertFingerprint,
      lastAlertAtMs: typeof parsed.lastAlertAtMs === "number" ? parsed.lastAlertAtMs : memoryState.lastAlertAtMs,
    };
  } catch {
    // Fall back to in-memory state if state file does not exist yet
  }
  return memoryState;
}

function writeScheduledState(next: ScheduledState) {
  memoryState = next;
  try {
    mkdirSync(dirname(STATE_FILE_PATH), { recursive: true, mode: 0o700 });
    writeFileSync(STATE_FILE_PATH, JSON.stringify(next), { encoding: "utf8", mode: 0o600 });
  } catch {
    // Non-fatal in read-only or non-VPS environments
  }
}

function getBeijingDateAndTime(): { dateKey: string; hhmm: string } {
  const now = new Date();
  const dateKey = now.toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
  const hhmm = now.toLocaleTimeString("en-GB", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return { dateKey, hhmm };
}

export async function POST(request: Request) {
  const expectedSecret = String(process.env.INTERNAL_JOB_SECRET ?? "").trim();
  if (!expectedSecret) {
    return NextResponse.json({ ok: false, error: "INTERNAL_JOB_SECRET not configured" }, { status: 503 });
  }

  const providedSecret =
    request.headers.get("x-internal-secret") ??
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    "";

  if (!verifyInternalSecret(providedSecret, expectedSecret)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    forceDailyReport?: boolean;
    forceAnomalyCheck?: boolean;
  } | null;

  const forceDailyReport = Boolean(body?.forceDailyReport);
  const forceAnomalyCheck = Boolean(body?.forceAnomalyCheck);

  const [adminIds, settings] = await Promise.all([
    getAuthorizedTelegramAdminIds(),
    loadTelegramAiAndModSettings(true),
  ]);

  if (adminIds.length === 0) {
    return NextResponse.json({ ok: true, skipped: true, reason: "no_admin_chat_id" });
  }

  const adminChatId = adminIds[0];
  const state = readScheduledState();
  const { dateKey, hhmm } = getBeijingDateAndTime();
  const nowMs = Date.now();
  const actions: string[] = [];

  // 1. Scheduled Daily Business Report (0 AI cost, fires once per Beijing day at configured HH:mm)
  const shouldSendDaily =
    forceDailyReport ||
    (settings.dailyReportEnabled &&
      hhmm === settings.dailyReportTime &&
      state.lastDailyReportDate !== dateKey);

  if (shouldSendDaily) {
    try {
      const reportHtml = await buildDailyBusinessReportForTelegram();
      const sent = await sendTelegramDirectReply({
        chatId: adminChatId,
        html: reportHtml,
      });
      if (sent.ok) {
        state.lastDailyReportDate = dateKey;
        writeScheduledState(state);
        actions.push("daily_report_sent");
      } else {
        actions.push("daily_report_failed");
      }
    } catch {
      actions.push("daily_report_error");
    }
  }

  // 2. Scheduled Silent Anomaly Patrol (every 15 minutes; 0 AI cost & 0 messages when healthy)
  const shouldRunAnomaly =
    forceAnomalyCheck ||
    (settings.anomalyMonitorEnabled && nowMs - state.lastAnomalyCheckMs >= ANOMALY_CHECK_INTERVAL_MS);

  if (shouldRunAnomaly) {
    state.lastAnomalyCheckMs = nowMs;
    writeScheduledState(state);
    try {
      const check = await runSiteAnomalyCheckForTelegram({ withAiDiagnosis: true });
      if (check.hasAnomaly) {
        const isSameAlert = check.fingerprint === state.lastAlertFingerprint;
        const cooldownElapsed = nowMs - state.lastAlertAtMs >= ANOMALY_ALERT_COOLDOWN_MS;
        if (forceAnomalyCheck || !isSameAlert || cooldownElapsed) {
          const sent = await sendTelegramDirectReply({
            chatId: adminChatId,
            html: check.html,
            replyMarkup: buildRetryInlineKeyboard(check.retryCandidates),
          });
          if (sent.ok) {
            state.lastAlertFingerprint = check.fingerprint;
            state.lastAlertAtMs = nowMs;
            writeScheduledState(state);
            actions.push("anomaly_alert_sent");
          } else {
            actions.push("anomaly_alert_failed");
          }
        } else {
          actions.push("anomaly_alert_deduped");
        }
      } else {
        if (state.lastAlertFingerprint) {
          state.lastAlertFingerprint = "";
          writeScheduledState(state);
        }
        actions.push("anomaly_healthy");
      }
    } catch {
      actions.push("anomaly_check_error");
    }
  }

  return NextResponse.json({
    ok: true,
    beijingDate: dateKey,
    beijingTime: hhmm,
    configuredReportTime: settings.dailyReportTime,
    dailyReportEnabled: settings.dailyReportEnabled,
    anomalyMonitorEnabled: settings.anomalyMonitorEnabled,
    actions,
  });
}
