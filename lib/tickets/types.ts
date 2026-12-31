export type TicketType = "order" | "recharge" | "account" | "api" | "other";
export type TicketPriority = "normal" | "urgent" | "emergency";
export type TicketStatus = "processing" | "completed";

export const TICKET_TYPES: { value: TicketType; label: string; desc: string }[] = [
  { value: "order", label: "订单售后", desc: "未发货、卡密异常、充值未到账等" },
  { value: "recharge", label: "充值问题", desc: "余额充值、汇率计算、USDT转账未入账等" },
  { value: "account", label: "账号异常", desc: "账号密码错误、2FA失效、区域限制等" },
  { value: "api", label: "接口对接", desc: "API申请、商户密钥、加白与接口调用" },
  { value: "other", label: "其他问题", desc: "商务合作、功能建议与体验反馈" },
];

export const TICKET_PRIORITIES: { value: TicketPriority; label: string; color: string }[] = [
  { value: "normal", label: "普通", color: "text-slate-600 bg-slate-100/90 border-slate-200" },
  { value: "urgent", label: "加急", color: "text-amber-700 bg-amber-50 border-amber-200/80" },
  { value: "emergency", label: "紧急", color: "text-rose-700 bg-rose-50 border-rose-200/80" },
];

export const TICKET_STATUSES: { value: TicketStatus; label: string; badgeClass: string }[] = [
  { value: "processing", label: "处理中", badgeClass: "bg-amber-50 text-amber-700 border-amber-200/80" },
  { value: "completed", label: "已处理", badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200/80" },
];

export interface TicketAttachment {
  name: string;
  url: string;
  mimeType: string;
  size?: number;
}

export const TICKET_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const TICKET_ALLOWED_ATTACHMENT_ACCEPT =
  "image/png,image/jpeg,image/webp,.pdf,application/pdf";

const TICKET_IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

const TICKET_DOC_MIME_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
};

const ALLOWED_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
]);

const ALLOWED_DOC_MIMES = new Set([
  "application/pdf",
]);

export function classifyTicketFile(
  fileName: string,
  rawMime?: string
): { kind: "image" | "document"; mimeType: string } | null {
  const mime = String(rawMime ?? "").split(";")[0].trim().toLowerCase();
  const lowerName = String(fileName ?? "").trim().toLowerCase();
  const dotIdx = lowerName.lastIndexOf(".");
  const ext = dotIdx >= 0 ? lowerName.slice(dotIdx) : "";

  if (ALLOWED_IMAGE_MIMES.has(mime)) {
    return { kind: "image", mimeType: mime === "image/jpg" ? "image/jpeg" : mime };
  }
  if (ALLOWED_DOC_MIMES.has(mime)) {
    return { kind: "document", mimeType: mime === "application/csv" ? "text/csv" : mime };
  }
  // Windows / WPS browsers frequently report empty MIME, application/octet-stream,
  // or vendor-specific WPS MIME strings for .xlsx / .xls / .csv / .txt files.
  if (ext && Object.prototype.hasOwnProperty.call(TICKET_DOC_MIME_BY_EXT, ext)) {
    return { kind: "document", mimeType: TICKET_DOC_MIME_BY_EXT[ext] };
  }
  if (ext && Object.prototype.hasOwnProperty.call(TICKET_IMAGE_MIME_BY_EXT, ext)) {
    return { kind: "image", mimeType: TICKET_IMAGE_MIME_BY_EXT[ext] };
  }
  return null;
}

export function normalizeTicketDataUrl(dataUrl: string, canonicalMime: string): string {
  const trimmed = String(dataUrl ?? "").trim();
  const commaIdx = trimmed.indexOf(",");
  if (!trimmed.startsWith("data:") || commaIdx === -1) return trimmed;
  const header = trimmed.slice(0, commaIdx);
  if (!header.toLowerCase().includes(";base64")) return trimmed;
  const payload = trimmed.slice(commaIdx + 1);
  return `data:${canonicalMime};base64,${payload}`;
}

export function isExcelAttachment(att: Pick<TicketAttachment, "name" | "mimeType">): boolean {
  const name = String(att.name ?? "").toLowerCase();
  const mime = String(att.mimeType ?? "").toLowerCase();
  return (
    name.endsWith(".xlsx") ||
    name.endsWith(".xls") ||
    name.endsWith(".csv") ||
    mime.includes("spreadsheetml") ||
    mime.includes("ms-excel") ||
    mime.includes("csv")
  );
}

export function formatAttachmentSize(size?: number): string {
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

export interface TicketMessageReplyQuote {
  messageId: string;
  sender: "user" | "support";
  senderName: string;
  excerpt: string;
}

export function buildMessageReplyExcerpt(
  message: Pick<TicketMessage, "content" | "images" | "attachments" | "recalled">,
  maxLen = 120
): string {
  if (message.recalled) return "该消息已撤回";
  const singleLine = String(message.content ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (singleLine) {
    return singleLine.length > maxLen ? `${singleLine.slice(0, maxLen)}…` : singleLine;
  }
  if (message.images && message.images.length > 0) {
    return message.images.length > 1 ? `[图片 ×${message.images.length}]` : "[图片]";
  }
  if (message.attachments && message.attachments.length > 0) {
    const firstName = message.attachments[0]?.name?.trim();
    return firstName ? `[附件: ${firstName.slice(0, 40)}]` : "[文件附件]";
  }
  return "[消息]";
}

export interface TicketMessage {
  id: string;
  sender: "user" | "support";
  senderName: string;
  readAt?: string;
  content: string;
  images?: string[];
  attachments?: TicketAttachment[];
  createdAt: string;
  replyTo?: TicketMessageReplyQuote;
  recalled?: boolean;
  recalledAt?: string;
  recalledBy?: "user" | "support";
  deletedByUser?: boolean;
  deletedAt?: string;
  originalContent?: string;
  originalImages?: string[];
  originalAttachments?: TicketAttachment[];
}

export interface TicketItem {
  id: string;
  userId?: string;
  channel?: "live_chat" | "ticket";
  title: string;
  type: TicketType;
  priority: TicketPriority;
  status: TicketStatus;
  orderNo?: string;
  email: string;
  description: string;
  images?: string[];
  attachments?: TicketAttachment[];
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
  hasUnreadReply?: boolean;
  isFlagged?: boolean;
  messages: TicketMessage[];
}

export interface TicketCounts {
  processing: number;
  completed: number;
  flagged: number;
  unread: number;
  total: number;
}

export const STORAGE_KEY = "jianlian_shop_tickets_v1";
export const TICKET_RETENTION_DAYS = 90;
export const LIVE_CHAT_RETENTION_DAYS = 7;
export const TICKET_RETENTION_NOTICE = `未解决的售后工单不会自动清理。已解决的工单默认保留 ${TICKET_RETENTION_DAYS} 天。未关联订单的纯聊天连续 ${LIVE_CHAT_RETENTION_DAYS} 天没有新消息后自动删除。`;
export const TICKET_RETENTION_MS = TICKET_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export const FAKE_DEMO_TICKET_IDS = new Set([
  "GD-20261106-103033-3A25",
  "GD-20261122-140215-9F1C",
]);

export const FAKE_DEMO_EMAILS = new Set([
  "merchant@example.com",
  "vip_buyer@outlook.com",
]);

export function isFakeDemoTicket(ticket: Partial<TicketItem> | null | undefined): boolean {
  if (!ticket) return true;
  if (ticket.id && FAKE_DEMO_TICKET_IDS.has(String(ticket.id).trim())) return true;
  if (ticket.email && FAKE_DEMO_EMAILS.has(String(ticket.email).trim().toLowerCase())) return true;
  return false;
}

export function normalizeTicketStatus(raw: unknown): TicketStatus {
  return raw === "completed" ? "completed" : "processing";
}

export function formatTicketTimestamp(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const hour = pick("hour") === "24" ? "00" : pick("hour");
  return `${pick("year")}-${pick("month")}-${pick("day")} ${hour}:${pick("minute")}:${pick("second")}`;
}

export function generateTicketId(date = new Date()): string {
  const ts = formatTicketTimestamp(date);
  const dateStr = ts.slice(0, 10).replace(/-/g, "");
  const timeStr = ts.slice(11, 19).replace(/:/g, "");
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase().padEnd(4, "X");
  return `GD-${dateStr}-${timeStr}-${rand}`;
}

export function parseTicketTimeMs(raw?: string): number {
  if (!raw) return NaN;
  const normalized = String(raw).trim().replace(" ", "T");
  const withTz = /(?:Z|[+-]\d{2}:?\d{2})$/.test(normalized) ? normalized : `${normalized}+08:00`;
  return Date.parse(withTz);
}

export function ticketExpiresAtMs(ticket: Partial<TicketItem>): number {
  const chatOnly = ticket.channel === "live_chat" && ticket.type === "other" && !ticket.orderNo?.trim();
  if (!chatOnly && ticket.status !== "completed") return Infinity;

  // Receipts, flags, recalls and automatic acknowledgements are not new messages.
  let latest = -Infinity;
  for (const message of ticket.messages ?? []) {
    if (message.id?.startsWith("msg-ack-") || message.id?.startsWith("optimistic-")) continue;
    const sent = parseTicketTimeMs(message.createdAt);
    if (!Number.isFinite(sent)) return Infinity;
    latest = Math.max(latest, sent);
  }
  if (latest === -Infinity) latest = parseTicketTimeMs(ticket.createdAt);
  if (chatOnly) {
    return Number.isFinite(latest) ? latest + LIVE_CHAT_RETENTION_DAYS * 86_400_000 : Infinity;
  }

  // Previously even an ordinary staff reply set completed. Never infer intentional closure.
  const resolved = parseTicketTimeMs(ticket.resolvedAt);
  if (!Number.isFinite(resolved)) return Infinity;
  return Math.max(resolved, latest || resolved) + TICKET_RETENTION_MS;
}

export function isTicketWithinRetention(ticket: Partial<TicketItem> | null | undefined, nowMs = Date.now()): boolean {
  return Boolean(ticket && !isFakeDemoTicket(ticket) && nowMs < ticketExpiresAtMs(ticket));
}

export function filterRetainedTickets<T extends Partial<TicketItem>>(tickets: T[], nowMs = Date.now()): T[] {
  return tickets.filter((ticket) => isTicketWithinRetention(ticket, nowMs));
}

export function computeTicketCounts(tickets: TicketItem[]): TicketCounts {
  let processing = 0;
  let completed = 0;
  let flagged = 0;
  let unread = 0;
  for (const t of tickets) {
    if (!t) continue;
    if (t.status === "completed") completed += 1;
    else processing += 1;
    if (t.isFlagged) flagged += 1;
    if (t.hasUnreadReply) unread += 1;
  }
  return {
    processing,
    completed,
    flagged,
    unread,
    total: tickets.length,
  };
}

// 禁止在生产或任意设备注入任何写死的演示/测试假工单
export const INITIAL_ADMIN_DEMO_TICKETS: TicketItem[] = [];

export function clearLegacyLocalTickets(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

export function getAdminTicketsFromStorage(): TicketItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const retained = filterRetainedTickets(parsed).filter((t) => !isFakeDemoTicket(t));
        if (retained.length !== parsed.length) {
          if (retained.length === 0) window.localStorage.removeItem(STORAGE_KEY);
          else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(retained));
        }
        return retained.map((t: any) => ({
          ...t,
          status: normalizeTicketStatus(t.status),
        }));
      }
    }
  } catch {}
  return [];
}

export function getAdminTicketCounts(): { processing: number; completed: number; total: number } {
  const counts = computeTicketCounts(getAdminTicketsFromStorage());
  return {
    processing: counts.processing,
    completed: counts.completed,
    total: counts.total,
  };
}

// Old tickets without a verified owner stay isolated, even if contact emails match.
export function conversationKey(ticket: TicketItem) {
  return ticket.userId?.trim() ? "user:" + ticket.userId : "ticket:" + ticket.id;
}

export function groupConversations(tickets: TicketItem[]) {
  const groups = new Map<string, TicketItem[]>();
  for (const ticket of tickets) {
    const key = conversationKey(ticket);
    const group = groups.get(key);
    if (group) group.push(ticket);
    else groups.set(key, [ticket]);
  }
  return groups;
}

export function conversationMessages(tickets: TicketItem[]) {
  return tickets.flatMap(ticket =>
    ticket.messages.map(message => ({ ticket, message }))
  ).sort((a, b) => a.message.createdAt.localeCompare(b.message.createdAt)
    || a.ticket.createdAt.localeCompare(b.ticket.createdAt));
}

export function isUnreadMessage(message: TicketMessage, reader: TicketMessage["sender"]) {
  return message.sender !== reader && !message.readAt && !message.recalled && !message.deletedByUser
    && !message.id.startsWith("msg-ack-") && !message.id.startsWith("optimistic-");
}

export type TicketReceipt = { ticketId: string; messageId: string };

export function applyTicketReceipts(ticket: TicketItem, ids: Set<string>, reader: TicketMessage["sender"], readAt: string) {
  let changed = false;
  const messages = ticket.messages.map(message => {
    if (!ids.has(message.id) || !isUnreadMessage(message, reader)) return message;
    changed = true;
    return { ...message, readAt };
  });
  if (!changed) return ticket;
  const hasUnreadReply = reader === "user"
    ? Boolean(ticket.hasUnreadReply && messages.some(message => isUnreadMessage(message, "user")))
    : ticket.hasUnreadReply;
  return { ...ticket, messages, hasUnreadReply };
}

export function isAutoImagePlaceholderContent(content: string | null | undefined): boolean {
  const trimmed = String(content ?? "").trim();
  return (
    trimmed === "" ||
    trimmed === "（已发送图片附件）" ||
    trimmed === "(已发送图片附件)"
  );
}

export function isPureImageTicketMessage(msg: {
  content?: string | null;
  images?: readonly string[];
  attachments?: readonly unknown[];
  replyTo?: unknown;
}): boolean {
  return (
    Array.isArray(msg.images) &&
    msg.images.length > 0 &&
    !(Array.isArray(msg.attachments) && msg.attachments.length > 0) &&
    !msg.replyTo &&
    isAutoImagePlaceholderContent(msg.content)
  );
}
