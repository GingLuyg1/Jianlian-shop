import "server-only";

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type TelegramAiLogEntry = {
  timestamp: string;
  channel: "admin_private" | "group_support";
  chatId: string;
  senderName: string;
  prompt: string;
  reply: string;
  model: string;
  promptTokens?: number | null;
  completionTokens?: number | null;
  totalTokens?: number | null;
};

const PRIMARY_LOG_PATH = "/var/lib/jianlian/telegram-ai-logs.jsonl";
const FALLBACK_LOG_PATH = path.join(os.tmpdir(), "jianlian-telegram-ai-logs.jsonl");
const MAX_EXPORT_ROWS = 1000;

function resolveWritableLogPath(): string {
  const preferred = String(process.env.TELEGRAM_AI_LOG_FILE ?? PRIMARY_LOG_PATH).trim() || PRIMARY_LOG_PATH;
  try {
    const dir = path.dirname(preferred);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.accessSync(dir, fs.constants.W_OK);
    return preferred;
  } catch {
    return FALLBACK_LOG_PATH;
  }
}

export function appendTelegramAiLog(entry: TelegramAiLogEntry) {
  try {
    const logPath = resolveWritableLogPath();
    const line = `${JSON.stringify(entry)}\n`;
    fs.appendFileSync(logPath, line, { encoding: "utf8", mode: 0o600 });
  } catch {
    // Non-fatal: logging must never break AI responses.
  }
}

export function readRecentTelegramAiLogs(limit = MAX_EXPORT_ROWS): TelegramAiLogEntry[] {
  const candidates = [
    String(process.env.TELEGRAM_AI_LOG_FILE ?? PRIMARY_LOG_PATH).trim() || PRIMARY_LOG_PATH,
    FALLBACK_LOG_PATH,
  ];
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, "utf8");
      const lines = raw.split(/\r?\n/).filter(Boolean);
      const parsed: TelegramAiLogEntry[] = [];
      for (const line of lines.slice(-limit)) {
        try {
          const item = JSON.parse(line) as TelegramAiLogEntry;
          if (item && typeof item.timestamp === "string" && typeof item.prompt === "string") {
            parsed.push(item);
          }
        } catch {
          // skip corrupt line
        }
      }
      return parsed;
    } catch {
      continue;
    }
  }
  return [];
}

function escapeCsvCell(value: unknown): string {
  let text = String(value ?? "").replace(/\r?\n/g, " ");
  // Guard against Excel CSV formula injection
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildTelegramAiLogsCsv(entries: TelegramAiLogEntry[]): string {
  const headers = [
    "时间(北京时间)",
    "场景",
    "会话ID",
    "提问人",
    "提问内容",
    "AI回复内容",
    "模型",
    "输入Token",
    "输出Token",
    "总Token",
  ];
  const rows = [headers.map(escapeCsvCell).join(",")];
  for (const item of entries) {
    const bjTime = new Date(item.timestamp).toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour12: false,
    });
    const scene = item.channel === "group_support" ? "交流群智能客服" : "管理员私聊AI";
    rows.push(
      [
        bjTime,
        scene,
        item.chatId,
        item.senderName,
        item.prompt,
        item.reply,
        item.model,
        item.promptTokens ?? "",
        item.completionTokens ?? "",
        item.totalTokens ?? "",
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  // UTF-8 BOM so Windows Excel opens Chinese characters cleanly
  return `\uFEFF${rows.join("\r\n")}\r\n`;
}

export async function sendTelegramDocumentBuffer(params: {
  chatId: string;
  fileName: string;
  content: string;
  caption?: string;
}) {
  const token = String(process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const apiBase = String(process.env.TELEGRAM_API_BASE_URL ?? "https://api.telegram.org").trim().replace(/\/+$/, "");
  if (!token) return { ok: false, error: "未配置 TELEGRAM_BOT_TOKEN" };

  const form = new FormData();
  form.append("chat_id", params.chatId);
  if (params.caption) form.append("caption", params.caption);
  form.append("document", new Blob([params.content], { type: "text/csv;charset=utf-8" }), params.fileName);

  try {
    const res = await fetch(`${apiBase}/bot${token}/sendDocument`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
    if (!res.ok || data?.ok === false) {
      return { ok: false, error: data?.description || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "上传失败" };
  }
}
