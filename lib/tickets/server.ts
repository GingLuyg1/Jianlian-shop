import { createHash, randomUUID } from "crypto";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import {
  isSafeTicketAttachmentFilename,
  isSafeTicketAttachmentUrl,
  isSafeTicketImageUrl,
  validateTicketAttachmentDataUrl,
  validateTicketImageDataUrl,
} from "@/lib/tickets/media-validation.mjs";
import {
  applyTicketReceipts,
  buildMessageReplyExcerpt,
  conversationKey,
  isUnreadMessage,
  TICKET_PRIORITIES,
  TICKET_TYPES,
  computeTicketCounts,
  filterRetainedTickets,
  formatTicketTimestamp,
  generateTicketId,
  isFakeDemoTicket,
  normalizeTicketStatus,
  parseTicketTimeMs,
  ticketExpiresAtMs,
  type TicketAttachment,
  type TicketCounts,
  type TicketItem,
  type TicketMessage,
  type TicketMessageReplyQuote,
  type TicketPriority,
  type TicketType,
} from "@/lib/tickets/types";

const TICKETS_SETTING_KEY = "support_tickets_store_v1";
const TICKETS_COUNTS_SETTING_KEY = "support_tickets_counts_v1";
export const TICKET_MEDIA_BUCKET = "payment-proofs";
const ADMIN_STICKERS_PREFIX = "admin-stickers";
export const SAFE_ADMIN_STICKER_FILE_RE = /^[a-zA-Z0-9_-]{8,64}\.(png|jpg|jpeg|webp)$/;
const MAX_IMAGES_PER_ENTRY = 6;
const MAX_ATTACHMENTS_PER_ENTRY = 6;
const STORAGE_OFFLOAD_MIN_CHARS = 0;
// Egress guard: the whole ticket store lives in one site_settings row, so every cache miss
// downloads the full JSON blob. Production runs a single PM2 fork process and every write
// refreshes this cache immediately (writeAllServerTickets), while ticketCacheDeadline() still
// truncates the TTL at the earliest retention expiry. 60s keeps cross-process staleness bounded.
const TICKETS_CACHE_TTL_MS = 60_000;

const VALID_TYPES = new Set<TicketType>(TICKET_TYPES.map((t) => t.value));
const VALID_PRIORITIES = new Set<TicketPriority>(TICKET_PRIORITIES.map((p) => p.value));

// In-process warm cache + revision + serialized mutation queue (prevents concurrent
// read-modify-write overwrites and avoids re-downloading the store on every poll).
let ticketsCache: TicketItem[] | null = null;
let ticketsCacheExpiresAt = 0;
let ticketsInFlightRead: Promise<TicketItem[]> | null = null;
let ticketsStoreRevision = Date.now();
let mutationVersion: string | null = null;

class TicketWriteConflict extends Error {}
let ticketsMutationQueue: Promise<unknown> = Promise.resolve();
let legacyCompactionScheduled = false;

export function hasWarmTicketsCache(): boolean {
  return ticketsCache !== null && Date.now() < ticketsCacheExpiresAt;
}

export function getTicketsStoreRevision(): number {
  return ticketsStoreRevision;
}

function enqueueTicketMutation<T>(fn: () => Promise<T>): Promise<T> {
  const run = ticketsMutationQueue.then(async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await fn();
      } catch (error) {
        if (!(error instanceof TicketWriteConflict) || attempt >= 2) throw error;
      }
    }
  });
  ticketsMutationQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

const OFFLOADABLE_DATA_URL_RE = /^data:(image\/(?:png|jpe?g|webp)|application\/pdf);base64,/i;
const MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

async function offloadDataUrlToPrivateStorage(
  ticketId: string,
  url: string,
  options?: { failClosed?: boolean }
): Promise<string> {
  if (!url) return url;
  if (!url.startsWith("data:")) return url;
  const failClosed = Boolean(options?.failClosed);
  const match = url.match(OFFLOADABLE_DATA_URL_RE);
  if (!match) {
    if (failClosed) {
      throw new Error("新上传附件仅支持真实的 PNG / JPG / WebP 图片或 PDF 文件");
    }
    return url;
  }

  const rawMime = match[1].toLowerCase();
  const contentType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const ext = MIME_TO_EXT[rawMime];
  if (!ext) {
    if (failClosed) {
      throw new Error("不支持的附件类型，仅支持 PNG / JPG / WebP / PDF");
    }
    return url;
  }

  // Defense-in-depth: re-verify real file header magic bytes before writing to Storage.
  const verified = rawMime.startsWith("image/")
    ? validateTicketImageDataUrl(url)
    : validateTicketAttachmentDataUrl(url);
  if (!verified.ok) {
    console.warn("[tickets] storage offload rejected invalid magic bytes:", verified.reason);
    if (failClosed) {
      throw new Error("附件文件内容与扩展名不符或已损坏，请重新上传");
    }
    return url;
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    if (failClosed) {
      throw new Error("附件存储服务暂不可用，请稍后重试");
    }
    return url;
  }

  try {
    const base64 = url.slice(match[0].length);
    const buffer = Buffer.from(base64, "base64");
    if (!buffer.length || buffer.length > 5 * 1024 * 1024) {
      if (failClosed) {
        throw new Error("附件大小无效或超过 5MB 限制");
      }
      return url;
    }
    const safeTicketId = /^GD-[A-Z0-9-]+$/.test(ticketId) ? ticketId : "GD-MISC";
    const storagePath = `ticket-media/${safeTicketId}/${Date.now()}-${randomUUID()}.${ext}`;
    const { error } = await service.storage.from(TICKET_MEDIA_BUCKET).upload(storagePath, buffer, {
      contentType,
      upsert: false,
    });
    if (error) {
      console.warn("[tickets] storage offload skipped:", error.message);
      if (failClosed) {
        throw new Error(`附件上传私有存储失败：${error.message}`);
      }
      return url;
    }
    return `/api/tickets/media?path=${encodeURIComponent(storagePath)}`;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("[tickets] storage offload error:", msg);
    if (failClosed) {
      throw err instanceof Error ? err : new Error("附件上传失败，请稍后重试");
    }
    return url;
  }
}

function extractTicketStoragePath(raw?: string): string | null {
  if (!raw || !raw.startsWith("/api/tickets/media?path=")) return null;
  try {
    const parsed = new URL(raw, "https://jianlian.shop");
    const storagePath = parsed.searchParams.get("path") ?? "";
    if (
      !storagePath.includes("..") &&
      /^ticket-media\/GD-[A-Z0-9-]+\/[a-zA-Z0-9._-]+$/.test(storagePath)
    ) {
      return storagePath;
    }
  } catch {
    // ignore malformed URLs
  }
  return null;
}

function collectTicketStoragePaths(tickets: TicketItem[]): Set<string> {
  const paths = new Set<string>();
  const addUrl = (raw?: string) => {
    const storagePath = extractTicketStoragePath(raw);
    if (storagePath) paths.add(storagePath);
  };
  for (const t of tickets) {
    t.images?.forEach(addUrl);
    t.attachments?.forEach((a) => addUrl(a.url));
    for (const m of t.messages) {
      m.images?.forEach(addUrl);
      m.originalImages?.forEach(addUrl);
      m.attachments?.forEach((a) => addUrl(a.url));
      m.originalAttachments?.forEach((a) => addUrl(a.url));
    }
  }
  return paths;
}

function removeTicketStoragePathsBestEffort(paths: string[]) {
  if (paths.length === 0) return;
  const service = getSupabaseServiceRoleClient();
  if (!service) return;
  void service.storage
    .from(TICKET_MEDIA_BUCKET)
    .remove(paths)
    .then(
      ({ error }) => {
        if (error) {
          console.warn("[tickets] storage media cleanup error:", error.message);
        }
      },
      (err) => {
        console.warn("[tickets] storage media cleanup failed:", err instanceof Error ? err.message : String(err));
      }
    );
}

function cleanupOrphanTicketStoragePaths(beforePaths: Set<string>, afterTickets: TicketItem[]) {
  if (beforePaths.size === 0) return;
  const afterPaths = collectTicketStoragePaths(afterTickets);
  const orphans = Array.from(beforePaths).filter((p) => !afterPaths.has(p));
  removeTicketStoragePathsBestEffort(orphans);
}

function collectUploadedUrlsForRollback(images?: string[], attachments?: TicketAttachment[]): string[] {
  const out: string[] = [];
  for (const u of images ?? []) {
    const p = extractTicketStoragePath(u);
    if (p) out.push(p);
  }
  for (const a of attachments ?? []) {
    const p = extractTicketStoragePath(a.url);
    if (p) out.push(p);
  }
  return out;
}

function maskTicketEmailSummary(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (!normalized.includes("@")) return "—";
  const [name, domain] = normalized.split("@");
  const prefix = name.slice(0, 2) || "*";
  return `${prefix}${"*".repeat(Math.max(2, name.length - 2))}@${domain}`;
}

function hashTicketEmailRecipient(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

function escapeTicketEmailHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const TICKET_REPLY_EMAIL_COOLDOWN_MS = 10 * 60 * 1000;

async function cancelPendingTicketReplyEmails(ticketIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(ticketIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return;
  const service = getSupabaseServiceRoleClient();
  if (!service) return;
  try {
    const nowIso = new Date().toISOString();
    const { error } = await service
      .from("email_delivery_jobs")
      .update({
        status: "cancelled",
        next_retry_at: null,
        cancelled_at: nowIso,
        last_error_code: "TICKET_REPLY_ALREADY_READ",
        last_error_message: "客户已在 10 分钟内查看客服回复，自动取消邮件通知",
        updated_at: nowIso,
      })
      .eq("template_code", "ticket_reply_notification")
      .eq("business_type", "ticket")
      .in("business_id", uniqueIds)
      .in("status", ["pending", "retrying"]);
    if (error) {
      console.warn("[tickets] failed to cancel pending reply emails:", error.message);
    }
  } catch (err) {
    console.warn(
      "[tickets] cancel pending reply emails skipped:",
      err instanceof Error ? err.message : String(err)
    );
  }
}

export async function hasUnreadSupportReplyForTicket(
  ticketId: string,
  _messageId?: string | null
): Promise<boolean> {
  const cleanId = String(ticketId ?? "").trim();
  if (!cleanId) return false;
  try {
    const all = await readAllServerTickets({ forceFresh: true });
    const ticket = all.find((t) => t.id === cleanId);
    if (!ticket) return false;
    return Boolean(
      ticket.hasUnreadReply || ticket.messages.some((m) => isUnreadMessage(m, "user"))
    );
  } catch (err) {
    console.warn(
      "[tickets] unread check before email dispatch failed open:",
      err instanceof Error ? err.message : String(err)
    );
    return true;
  }
}

async function enqueueTicketReplyEmailNotification(
  ticket: TicketItem,
  replyMessage: TicketMessage
): Promise<void> {
  if (!ticket.userId) return;
  const service = getSupabaseServiceRoleClient();
  if (!service) return;

  try {
    const { data: userRes, error: userErr } = await service.auth.admin.getUserById(ticket.userId);
    const trustedEmail = String(userRes?.user?.email ?? "").trim().toLowerCase();
    if (userErr || !trustedEmail || !trustedEmail.includes("@") || trustedEmail.endsWith("@guest.jianlian.shop")) {
      return;
    }

    // Cooldown guard: avoid flooding the customer's inbox when support sends multiple quick replies
    // within 10 minutes on the same ticket.
    const cooldownSinceIso = new Date(Date.now() - TICKET_REPLY_EMAIL_COOLDOWN_MS).toISOString();
    try {
      const { data: recentJobs, error: recentErr } = await service
        .from("email_delivery_jobs")
        .select("id,created_at")
        .eq("template_code", "ticket_reply_notification")
        .eq("business_type", "ticket")
        .eq("business_id", ticket.id)
        .in("status", ["pending", "processing", "retrying", "sent"])
        .gte("created_at", cooldownSinceIso)
        .limit(1);
      if (recentErr) {
        console.warn("[tickets] reply email cooldown check failed:", recentErr.message);
      } else if (Array.isArray(recentJobs) && recentJobs.length > 0) {
        return;
      }
    } catch (cooldownErr) {
      console.warn(
        "[tickets] reply email cooldown check skipped:",
        cooldownErr instanceof Error ? cooldownErr.message : String(cooldownErr)
      );
    }

    const excerpt = replyMessage.content.replace(/\s+/g, " ").trim().slice(0, 240);
    const subject = `【Jianlian Shop】工单 ${ticket.id} 有新客服回复`;
    const ticketUrl = "https://www.jianlian.shop/tickets";
    const safeTitle = escapeTicketEmailHtml(ticket.title || ticket.id);
    const safeExcerpt = escapeTicketEmailHtml(excerpt || "官方客服已回复您的工单，请登录查看详情。");
    const html = [
      `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#0f172a;max-width:560px">`,
      `<h2 style="margin:0 0 12px;font-size:18px">您的工单收到新回复</h2>`,
      `<p style="margin:0 0 8px">工单编号：<strong>${escapeTicketEmailHtml(ticket.id)}</strong></p>`,
      `<p style="margin:0 0 12px">工单主题：${safeTitle}</p>`,
      `<div style="padding:12px 14px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;margin-bottom:16px">${safeExcerpt}</div>`,
      `<p style="margin:0 0 14px;font-size:12px;color:#64748b">若您在网页端已查看，系统会自动取消邮件提醒；为避免重复打扰，10 分钟内多次回复仅发送一次邮件通知，请点击下方按钮查看完整最新对话。</p>`,
      `<p style="margin:0"><a href="${ticketUrl}" style="display:inline-block;padding:10px 16px;background:#f97316;color:#fff;text-decoration:none;border-radius:8px;font-weight:600">登录查看并继续回复</a></p>`,
      `</div>`,
    ].join("");
    const text = `您的工单 ${ticket.id}（${ticket.title || ticket.id}）收到新客服回复：\n${excerpt}\n\n（若您在网页端已查看，系统会自动取消邮件提醒；为避免重复打扰，10 分钟内多次回复仅发送一次邮件通知）\n请登录查看完整最新对话：${ticketUrl}`;

    // Delay dispatch by 10 minutes via next_retry_at so jianlian-email-worker.timer sends it
    // ONLY if the customer has not read the reply inside the web UI during that window.
    const sendAtIso = new Date(Date.now() + TICKET_REPLY_EMAIL_COOLDOWN_MS).toISOString();
    const idempotencyKey = `ticket_reply:${ticket.id}:${replyMessage.id}`;
    const { error: insertErr } = await service
      .from("email_delivery_jobs")
      .insert({
        user_id: ticket.userId,
        template_id: null,
        template_code: "ticket_reply_notification",
        recipient_summary: maskTicketEmailSummary(trustedEmail),
        recipient_hash: hashTicketEmailRecipient(trustedEmail),
        recipient_encrypted_or_reference: `profile:${ticket.userId}`,
        subject_rendered: subject,
        html_rendered: html,
        text_rendered: text,
        business_type: "ticket",
        business_id: ticket.id,
        business_no: ticket.id,
        idempotency_key: idempotencyKey,
        status: "pending",
        next_retry_at: sendAtIso,
        metadata: { ticket_id: ticket.id, message_id: replyMessage.id, delay_until: sendAtIso },
      });

    if (insertErr && insertErr.code !== "23505") {
      console.warn("[tickets] failed to enqueue reply email:", insertErr.message);
    }
  } catch (err) {
    console.warn("[tickets] reply email notification skipped:", err instanceof Error ? err.message : String(err));
  }
}

async function offloadTicketMedia(
  ticket: TicketItem,
  options?: { failClosed?: boolean }
): Promise<{ ticket: TicketItem; changed: boolean }> {
  let changed = false;

  const offloadImages = async (imgs?: string[]) => {
    if (!imgs || imgs.length === 0) return imgs;
    const out = await Promise.all(
      imgs.map(async (u) => {
        const next = await offloadDataUrlToPrivateStorage(ticket.id, u, options);
        if (next !== u) changed = true;
        return next;
      })
    );
    return out;
  };

  const offloadAtts = async (atts?: TicketAttachment[]) => {
    if (!atts || atts.length === 0) return atts;
    const out = await Promise.all(
      atts.map(async (a) => {
        const nextUrl = await offloadDataUrlToPrivateStorage(ticket.id, a.url, options);
        if (nextUrl !== a.url) {
          changed = true;
          return { ...a, url: nextUrl };
        }
        return a;
      })
    );
    return out;
  };

  const nextImages = await offloadImages(ticket.images);
  const nextAttachments = await offloadAtts(ticket.attachments);
  const nextMessages = await Promise.all(
    ticket.messages.map(async (m) => {
      const mImages = await offloadImages(m.images);
      const mAtts = await offloadAtts(m.attachments);
      const mOrigImages = await offloadImages(m.originalImages);
      const mOrigAtts = await offloadAtts(m.originalAttachments);
      return {
        ...m,
        ...(mImages ? { images: mImages } : {}),
        ...(mAtts ? { attachments: mAtts } : {}),
        ...(mOrigImages ? { originalImages: mOrigImages } : {}),
        ...(mOrigAtts ? { originalAttachments: mOrigAtts } : {}),
      };
    })
  );

  if (!changed) return { ticket, changed: false };
  return {
    changed: true,
    ticket: {
      ...ticket,
      ...(nextImages ? { images: nextImages } : {}),
      ...(nextAttachments ? { attachments: nextAttachments } : {}),
      messages: nextMessages,
    },
  };
}

function hasInlineLargeMedia(tickets: TicketItem[]): boolean {
  for (const t of tickets) {
    if (t.images?.some((u) => u.length >= STORAGE_OFFLOAD_MIN_CHARS && OFFLOADABLE_DATA_URL_RE.test(u))) return true;
    if (t.attachments?.some((a) => a.url.length >= STORAGE_OFFLOAD_MIN_CHARS && OFFLOADABLE_DATA_URL_RE.test(a.url))) return true;
    for (const m of t.messages) {
      if (m.images?.some((u) => u.length >= STORAGE_OFFLOAD_MIN_CHARS && OFFLOADABLE_DATA_URL_RE.test(u))) return true;
      if (m.originalImages?.some((u) => u.length >= STORAGE_OFFLOAD_MIN_CHARS && OFFLOADABLE_DATA_URL_RE.test(u))) return true;
      if (m.attachments?.some((a) => a.url.length >= STORAGE_OFFLOAD_MIN_CHARS && OFFLOADABLE_DATA_URL_RE.test(a.url))) return true;
      if (m.originalAttachments?.some((a) => a.url.length >= STORAGE_OFFLOAD_MIN_CHARS && OFFLOADABLE_DATA_URL_RE.test(a.url))) return true;
    }
  }
  return false;
}

function sanitizeImages(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((item): item is string => typeof item === "string" && isSafeTicketImageUrl(item, { allowExternalHttps: true }))
    .map((item) => item.trim())
    .slice(0, MAX_IMAGES_PER_ENTRY);
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeAttachments(raw: unknown): TicketAttachment[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned: TicketAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name.trim().slice(0, 200) : "";
    const url = typeof rec.url === "string" ? rec.url.trim() : "";
    const mimeType = typeof rec.mimeType === "string" ? rec.mimeType.trim().slice(0, 120) : "application/octet-stream";
    const size = typeof rec.size === "number" && Number.isFinite(rec.size) ? Math.max(0, Math.floor(rec.size)) : undefined;
    if (!name || !url || !isSafeTicketAttachmentUrl(url, { allowExternalHttps: true, filename: name })) continue;
    cleaned.push({ name, url, mimeType, size });
    if (cleaned.length >= MAX_ATTACHMENTS_PER_ENTRY) break;
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeSubmittedImages(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    throw new Error("图片参数格式无效");
  }
  if (raw.length === 0) return undefined;
  const cleaned: string[] = [];
  for (const item of raw.slice(0, MAX_IMAGES_PER_ENTRY)) {
    if (
      typeof item !== "string" ||
      !item.trim().startsWith("data:") ||
      !isSafeTicketImageUrl(item, { allowExternalHttps: false })
    ) {
      throw new Error("图片文件格式无效或已损坏，仅支持真实的 PNG / JPG / WebP 图片");
    }
    cleaned.push(item.trim());
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeSubmittedAttachments(raw: unknown): TicketAttachment[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    throw new Error("附件参数格式无效");
  }
  if (raw.length === 0) return undefined;
  const cleaned: TicketAttachment[] = [];
  for (const item of raw.slice(0, MAX_ATTACHMENTS_PER_ENTRY)) {
    if (!item || typeof item !== "object") {
      throw new Error("附件格式无效");
    }
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name.trim().slice(0, 200) : "";
    const url = typeof rec.url === "string" ? rec.url.trim() : "";
    const mimeType = typeof rec.mimeType === "string" ? rec.mimeType.trim().slice(0, 120) : "application/octet-stream";
    const size = typeof rec.size === "number" && Number.isFinite(rec.size) ? Math.max(0, Math.floor(rec.size)) : undefined;
    if (!name || !isSafeTicketAttachmentFilename(name)) {
      throw new Error("附件文件名包含不支持或受限制的扩展名");
    }
    if (
      !url ||
      !url.startsWith("data:") ||
      !isSafeTicketAttachmentUrl(url, { allowExternalHttps: false, filename: name })
    ) {
      throw new Error("附件内容与文件格式不符，新上传仅支持真实的 PNG / JPG / WebP 图片或 PDF 文件");
    }
    cleaned.push({ name, url, mimeType, size });
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeReplyTo(raw: unknown): TicketMessageReplyQuote | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const rec = raw as Record<string, unknown>;
  const messageId = typeof rec.messageId === "string" ? rec.messageId.trim().slice(0, 128) : "";
  if (!messageId) return undefined;
  const sender = rec.sender === "support" ? "support" : "user";
  const senderName =
    typeof rec.senderName === "string" && rec.senderName.trim()
      ? rec.senderName.trim().slice(0, 80)
      : sender === "support"
        ? "Jianlian 官方客服"
        : "客户";
  const excerpt =
    typeof rec.excerpt === "string" && rec.excerpt.trim()
      ? rec.excerpt.replace(/\s+/g, " ").trim().slice(0, 140)
      : "[消息]";
  return { messageId, sender, senderName, excerpt };
}

function resolveAuthoritativeReplyQuote(
  replyToMessageIdRaw: unknown,
  candidateTickets: TicketItem[],
  allowDeletedByUser: boolean
): TicketMessageReplyQuote | undefined {
  const replyToMessageId =
    typeof replyToMessageIdRaw === "string" ? replyToMessageIdRaw.trim().slice(0, 128) : "";
  if (!replyToMessageId) return undefined;
  for (const ticket of candidateTickets) {
    const found = ticket.messages.find((m) => m.id === replyToMessageId);
    if (!found) continue;
    if (found.recalled) return undefined;
    if (!allowDeletedByUser && found.deletedByUser) return undefined;
    return {
      messageId: found.id,
      sender: found.sender,
      senderName:
        found.sender === "support"
          ? found.senderName || "Jianlian 官方客服"
          : found.senderName || ticket.email || "客户",
      excerpt: buildMessageReplyExcerpt(found, 120),
    };
  }
  return undefined;
}

function normalizeTicketRecord(raw: unknown): TicketItem | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === "string" ? rec.id.trim() : "";
  if (!id) return null;

  const email = typeof rec.email === "string" ? rec.email.trim() : "";
  const title = typeof rec.title === "string" ? rec.title.trim() : "";
  const description = typeof rec.description === "string" ? rec.description : "";
  const type = VALID_TYPES.has(rec.type as TicketType) ? (rec.type as TicketType) : "other";
  const priority = VALID_PRIORITIES.has(rec.priority as TicketPriority) ? (rec.priority as TicketPriority) : "normal";
  const status = normalizeTicketStatus(rec.status);
  const createdAt = typeof rec.createdAt === "string" && rec.createdAt.trim() ? rec.createdAt.trim() : formatTicketTimestamp();
  const updatedAt = typeof rec.updatedAt === "string" && rec.updatedAt.trim() ? rec.updatedAt.trim() : createdAt;

  const messages: TicketMessage[] = Array.isArray(rec.messages)
    ? rec.messages
        .map((m): TicketMessage | null => {
          if (!m || typeof m !== "object") return null;
          const mr = m as Record<string, unknown>;
          const mid = typeof mr.id === "string" && mr.id.trim() ? mr.id.trim() : `msg-${Date.now()}`;
          const sender = mr.sender === "support" ? "support" : "user";
          const senderName = typeof mr.senderName === "string" && mr.senderName.trim()
            ? mr.senderName.trim()
            : sender === "support"
              ? "Jianlian 官方客服"
              : "我";
          const content = typeof mr.content === "string" ? mr.content : "";
          const mCreatedAt = typeof mr.createdAt === "string" && mr.createdAt.trim() ? mr.createdAt.trim() : createdAt;
          const recalled = Boolean(mr.recalled);
          const recalledAt = typeof mr.recalledAt === "string" && mr.recalledAt.trim() ? mr.recalledAt.trim() : undefined;
          const recalledBy = mr.recalledBy === "support" || mr.recalledBy === "user" ? mr.recalledBy : undefined;
          const deletedByUser = Boolean(mr.deletedByUser);
          const deletedAt = typeof mr.deletedAt === "string" && mr.deletedAt.trim() ? mr.deletedAt.trim() : undefined;
          const originalContent = typeof mr.originalContent === "string" ? mr.originalContent : undefined;
          const originalImages = sanitizeImages(mr.originalImages);
          const originalAttachments = sanitizeAttachments(mr.originalAttachments);
          const cleanImages = sanitizeImages(mr.images);
          const cleanAttachments = sanitizeAttachments(mr.attachments);
          const cleanReplyTo = sanitizeReplyTo(mr.replyTo);
          return {
            id: mid,
            sender,
            senderName,
            content: recalled ? "" : content,
            images: recalled ? undefined : cleanImages,
            attachments: recalled ? undefined : cleanAttachments,
            createdAt: mCreatedAt,
            readAt: typeof mr.readAt === "string" && Number.isFinite(Date.parse(mr.readAt)) ? mr.readAt : undefined,
            ...(recalled ? { recalled: true, recalledAt, recalledBy } : cleanReplyTo ? { replyTo: cleanReplyTo } : {}),
            ...(deletedByUser ? { deletedByUser: true, deletedAt } : {}),
            ...(originalContent !== undefined ? { originalContent } : {}),
            ...(originalImages ? { originalImages } : {}),
            ...(originalAttachments ? { originalAttachments } : {}),
          };
        })
        .filter((m): m is TicketMessage => Boolean(m))
    : [];

  const normalized: TicketItem = {
    id,
    // Legacy titles were user-editable. Only the server's original acknowledgement proves chat origin.
    channel: rec.channel === "live_chat" || (!rec.channel && messages.some((message) =>
      message.sender === "support" && message.id.startsWith("msg-ack-") &&
      message.content.startsWith(`您好！已接入在线客服（工单号【${id}】）`)
    )) ? "live_chat" : "ticket",
    userId: typeof rec.userId === "string" && rec.userId.trim() ? rec.userId.trim() : undefined,
    title: title || "售后咨询工单",
    type,
    priority,
    status,
    orderNo: typeof rec.orderNo === "string" && rec.orderNo.trim() ? rec.orderNo.trim() : undefined,
    email: email || "未登记邮箱",
    description,
    images: sanitizeImages(rec.images),
    attachments: sanitizeAttachments(rec.attachments),
    createdAt,
    updatedAt,
    resolvedAt: status === "completed"
      ? (typeof rec.resolvedAt === "string" && rec.resolvedAt.trim()) || undefined
      : undefined,
    hasUnreadReply: Boolean(rec.hasUnreadReply),
    isFlagged: Boolean(rec.isFlagged),
    messages,
  };

  if (isFakeDemoTicket(normalized)) return null;
  return normalized;
}

function sortTicketsNewestFirst(tickets: TicketItem[]): TicketItem[] {
  return [...tickets].sort((a, b) => parseTicketTimeMs(b.updatedAt || b.createdAt) - parseTicketTimeMs(a.updatedAt || a.createdAt));
}

function getServiceClientOrThrow() {
  const client = getSupabaseServiceRoleClient();
  if (!client) {
    throw new Error("TICKET_SERVICE_ROLE_UNAVAILABLE");
  }
  return client;
}

async function readTicketSnapshot() {
  const { data, error } = await getServiceClientOrThrow()
    .from("site_settings")
    .select("setting_value,updated_at")
    .eq("setting_key", TICKETS_SETTING_KEY)
    .maybeSingle();
  if (error) throw new Error(`READ_TICKETS_FAILED: ${error.message}`);
  const rawList: unknown[] = data && Array.isArray(data.setting_value) ? data.setting_value : [];
  const normalized = rawList.map(normalizeTicketRecord).filter((item): item is TicketItem => Boolean(item));
  return { normalized, version: data?.updated_at ?? null };
}

function ticketCacheDeadline(tickets: TicketItem[], ttl: number) {
  return tickets.reduce((limit, ticket) => Math.min(limit, ticketExpiresAtMs(ticket)), Date.now() + ttl);
}

export async function readAllServerTickets(options?: { forceFresh?: boolean }): Promise<TicketItem[]> {
  const now = Date.now();
  if (!options?.forceFresh && ticketsCache && now < ticketsCacheExpiresAt) {
    return ticketsCache;
  }

  if (ticketsInFlightRead && !options?.forceFresh) {
    return ticketsInFlightRead;
  }

  const readPromise = (async () => {
    const revision = ticketsStoreRevision;
    const { normalized, version } = await readTicketSnapshot();
    if (options?.forceFresh) mutationVersion = version;
    if (revision !== ticketsStoreRevision && ticketsCache && !options?.forceFresh) return ticketsCache;
    const retained = sortTicketsNewestFirst(filterRetainedTickets(normalized));
    if (!options?.forceFresh && retained.length < normalized.length) {
      // Persist expiration even when everyone only polls. Re-read inside the queue
      // so a concurrent reply or reopen survives optimistic-lock retries.
      return enqueueTicketMutation(async () => {
        const fresh = await readTicketSnapshot();
        mutationVersion = fresh.version;
        return writeAllServerTickets(fresh.normalized);
      });
    }
    if (version) ticketsStoreRevision = Date.parse(version) || ticketsStoreRevision;
    ticketsCache = retained;
    ticketsCacheExpiresAt = ticketCacheDeadline(ticketsCache, TICKETS_CACHE_TTL_MS);

    // One-time background compaction: offload legacy multi-MB base64 blobs to private Storage
    // so subsequent reads & writes drop from ~5.8MB (3-8s) to ~15KB (<150ms).
    if (!legacyCompactionScheduled && hasInlineLargeMedia(retained)) {
      legacyCompactionScheduled = true;
      void compactLegacyTicketMedia().catch(() => {
        legacyCompactionScheduled = false;
      });
    }

    return retained;
  })();

  if (!options?.forceFresh) {
    ticketsInFlightRead = readPromise;
  }

  try {
    return await readPromise;
  } finally {
    if (ticketsInFlightRead === readPromise) {
      ticketsInFlightRead = null;
    }
  }
}

async function writeAllServerTickets(
  tickets: TicketItem[],
  updatedBy?: string | null,
  previousMediaPaths?: Set<string>
): Promise<TicketItem[]> {
  const service = getServiceClientOrThrow();
  // Age and resolution alone determine retention. Never evict older open tickets by count.
  const beforePaths = previousMediaPaths ?? collectTicketStoragePaths(tickets);
  const clean = sortTicketsNewestFirst(filterRetainedTickets(tickets));

  const row: Record<string, unknown> = {
    setting_key: TICKETS_SETTING_KEY,
    setting_value: clean,
    setting_type: "json",
    setting_group: "order",
    is_public: false,
    description: "Server-synced support tickets and live chats",
  };
  if (updatedBy) {
    row.updated_by = updatedBy;
  }

  // Use the exact timestamp read inside the mutation queue, including microseconds.
  // A concurrent worker may have appended a reply while this worker marked a message read.
  const { data, error } = mutationVersion
    ? await service.from("site_settings").update(row).eq("setting_key", TICKETS_SETTING_KEY)
        .eq("updated_at", mutationVersion).select("updated_at").maybeSingle()
    : await service.from("site_settings").insert(row).select("updated_at").single();
  if ((!error && !data) || error?.code === "23505") throw new TicketWriteConflict("WRITE_TICKETS_CONFLICT");

  if (error) {
    throw new Error(`WRITE_TICKETS_FAILED: ${error.message}`);
  }

  cleanupOrphanTicketStoragePaths(beforePaths, clean);

  // Immediately refresh warm cache and bump revision
  ticketsCache = clean;
  ticketsCacheExpiresAt = ticketCacheDeadline(ticketsCache, TICKETS_CACHE_TTL_MS);
  ticketsStoreRevision = Date.parse(data?.updated_at ?? "") || Date.now();

  // Persist lightweight summary row asynchronously so mutations don't block on a 2nd DB round-trip
  const counts = computeTicketCounts(clean);
  void service
    .from("site_settings")
    .upsert(
      {
        setting_key: TICKETS_COUNTS_SETTING_KEY,
        setting_value: { ...counts, validUntil: ticketCacheDeadline(clean, TICKET_COUNTS_CACHE_MAX_AGE_MS) },
        setting_type: "json",
        setting_group: "order",
        is_public: false,
        description: "Lightweight ticket counts summary for admin sidebar",
        ...(updatedBy ? { updated_by: updatedBy } : {}),
      },
      { onConflict: "setting_key" }
    )
    .then(() => undefined, () => undefined);

  return clean;
}

export async function compactLegacyTicketMedia(): Promise<{ compactedTickets: number }> {
  return enqueueTicketMutation(async () => {
    const existing = await readAllServerTickets({ forceFresh: true });
    let compactedTickets = 0;
    const nextAll: TicketItem[] = [];
    for (const t of existing) {
      const { ticket, changed } = await offloadTicketMedia(t);
      if (changed) compactedTickets += 1;
      nextAll.push(ticket);
    }
    if (compactedTickets > 0) {
      await writeAllServerTickets(nextAll);
    }
    return { compactedTickets };
  });
}

export async function canAccessTicketMedia(
  ticketId: string,
  user: { id: string; email?: string | null }
): Promise<boolean> {
  const all = await readAllServerTickets();
  const target = all.find((t) => t.id === ticketId);
  if (!target) return false;
  return isTicketOwnedByUser(target, user);
}

const TICKET_COUNTS_CACHE_MAX_AGE_MS = 60 * 60 * 1000;

export async function getAdminTicketCountsFast(options?: { readOnly?: boolean }): Promise<TicketCounts> {
  const service = getServiceClientOrThrow();
  const { data, error } = await service
    .from("site_settings")
    .select("setting_value")
    .eq("setting_key", TICKETS_COUNTS_SETTING_KEY)
    .maybeSingle();

  if (!error && data?.setting_value && typeof data.setting_value === "object") {
    const raw = data.setting_value as Record<string, unknown>;
    const processing = Number(raw.processing);
    const completed = Number(raw.completed);
    const total = Number(raw.total);
    const flagged = Number(raw.flagged ?? 0);
    const unread = Number(raw.unread ?? 0);
    const isFresh = typeof raw.validUntil === "number" && Date.now() < raw.validUntil;
    if (isFresh && Number.isFinite(processing) && Number.isFinite(completed) && Number.isFinite(total)) {
      return {
        processing,
        completed,
        total,
        flagged: Number.isFinite(flagged) ? flagged : 0,
        unread: Number.isFinite(unread) ? unread : 0,
      };
    }
  }

  if (options?.readOnly) {
    if (error) throw new Error(`READ_TICKETS_FAILED: ${error.message}`);
    // Badge reads must not trigger cleanup, media offloading, or summary writes.
    return computeTicketCounts(filterRetainedTickets((await readTicketSnapshot()).normalized));
  }
  const all = await readAllServerTickets();
  const counts = computeTicketCounts(all);
  await service
    .from("site_settings")
    .upsert(
      {
        setting_key: TICKETS_COUNTS_SETTING_KEY,
        setting_value: { ...counts, validUntil: ticketCacheDeadline(all, TICKET_COUNTS_CACHE_MAX_AGE_MS) },
        setting_type: "json",
        setting_group: "order",
        is_public: false,
        description: "Lightweight ticket counts summary for admin sidebar",
      },
      { onConflict: "setting_key" }
    )
    .then(() => undefined, () => undefined);
  return counts;
}

function isTicketOwnedByUser(ticket: TicketItem, user: { id: string; email?: string | null }): boolean {
  if (ticket.userId) {
    return ticket.userId === user.id;
  }
  const userEmail = (user.email ?? "").trim().toLowerCase();
  const ticketEmail = (ticket.email ?? "").trim().toLowerCase();
  return Boolean(userEmail && ticketEmail && userEmail === ticketEmail);
}

function sanitizeTicketForCustomer(ticket: TicketItem): TicketItem {
  const visibleMessages: TicketMessage[] = [];
  for (const m of ticket.messages) {
    if (m.deletedByUser) continue;
    visibleMessages.push({
      id: m.id,
      sender: m.sender,
      senderName: m.senderName,
      content: m.recalled ? "" : m.content,
      images: m.recalled ? undefined : m.images,
      attachments: m.recalled ? undefined : m.attachments,
      createdAt: m.createdAt,
      readAt: m.readAt,
      ...(!m.recalled && m.replyTo ? { replyTo: m.replyTo } : {}),
      ...(m.recalled ? { recalled: true, recalledAt: m.recalledAt, recalledBy: m.recalledBy } : {}),
    });
  }
  return { ...ticket, messages: visibleMessages };
}

export async function listUserServerTickets(user: { id: string; email?: string | null }): Promise<{
  tickets: TicketItem[];
  counts: TicketCounts;
}> {
  const all = await readAllServerTickets();
  const owned = all.filter((t) => isTicketOwnedByUser(t, user)).map(sanitizeTicketForCustomer);
  return {
    tickets: owned,
    counts: computeTicketCounts(owned),
  };
}

export async function listAdminServerTickets(): Promise<{
  tickets: TicketItem[];
  counts: TicketCounts;
}> {
  const all = await readAllServerTickets();
  const counts = computeTicketCounts(all);
  // TICKETS_COUNTS_SETTING_KEY is refreshed on writes and on stale summary reads.
  return {
    tickets: all,
    counts,
  };
}

export async function createUserServerTicket(
  user: { id: string; email?: string | null },
  input: {
    type?: unknown;
    priority?: unknown;
    orderNo?: unknown;
    email?: unknown;
    title?: unknown;
    description?: unknown;
    images?: unknown;
    attachments?: unknown;
    channel?: unknown;
  }
): Promise<{ ticket: TicketItem; tickets: TicketItem[]; counts: TicketCounts }> {
  const isLiveChat = input.channel === "live_chat";
  const images = sanitizeSubmittedImages(input.images);
  const attachments = sanitizeSubmittedAttachments(input.attachments);
  const rawDescription = typeof input.description === "string" ? input.description.trim() : "";
  const description =
    rawDescription || (isLiveChat && (images?.length || attachments?.length) ? "（发送了咨询截图）" : "");
  if (isLiveChat) {
    if (!description && !images?.length && !attachments?.length) {
      throw new Error("请输入咨询内容或添加截图");
    }
  } else if (description.length < 6) {
    throw new Error("请详细描述遇到的问题（至少6个字）");
  }
  if (description.length > 5000) {
    throw new Error("问题描述不能超过 5000 字");
  }

  const type = VALID_TYPES.has(input.type as TicketType)
    ? (input.type as TicketType)
    : isLiveChat
      ? "other"
      : "order";
  const priority = VALID_PRIORITIES.has(input.priority as TicketPriority) ? (input.priority as TicketPriority) : "normal";
  const orderNo = typeof input.orderNo === "string" ? input.orderNo.trim().slice(0, 80) : "";
  const rawEmail = typeof input.email === "string" ? input.email.trim().slice(0, 120) : "";
  const email = rawEmail || (user.email ?? "").trim() || "未登记邮箱";

  const firstLine = description.split(/\r?\n/)[0]?.trim() || description;
  const rawTitle = typeof input.title === "string" ? input.title.trim().slice(0, 120) : "";
  const defaultTitle = firstLine.length > 28 ? `${firstLine.slice(0, 28)}...` : firstLine;
  const title = rawTitle || (isLiveChat ? `在线咨询 · ${defaultTitle}` : defaultTitle);

  const now = formatTicketTimestamp();
  const id = generateTicketId();
  const typeLabel = TICKET_TYPES.find((t) => t.value === type)?.label ?? "售后问题";
  const ackMessage = isLiveChat
    ? `您好！已接入在线客服（工单号【${id}】）。您的消息已实时同步至工单系统与客服端，您也可以继续补充订单号或截图，客服回复后会在此窗口自动显示。`
    : `您好！系统已接收到您的工单【${id}】。客服专员已接入排查（类型：${typeLabel}），我们将在 12 小时内通过此工单及邮箱与您同步进展。`;

  const offloadedImages = images
    ? await Promise.all(images.map((u) => offloadDataUrlToPrivateStorage(id, u, { failClosed: true })))
    : undefined;
  const offloadedAttachments = attachments
    ? await Promise.all(
        attachments.map(async (a) => ({
          ...a,
          url: await offloadDataUrlToPrivateStorage(id, a.url, { failClosed: true }),
        }))
      )
    : undefined;

  const readyTicket: TicketItem = {
    id,
    userId: user.id,
    channel: isLiveChat ? "live_chat" : "ticket",
    title,
    type,
    priority,
    status: "processing",
    orderNo: orderNo || undefined,
    email,
    description,
    images: offloadedImages,
    attachments: offloadedAttachments,
    createdAt: now,
    updatedAt: now,
    hasUnreadReply: false,
    isFlagged: false,
    messages: [
      {
        id: `msg-${Date.now()}`,
        sender: "user",
        senderName: email || "我",
        content: description,
        images: offloadedImages,
        attachments: offloadedAttachments,
        createdAt: now,
      },
      {
        id: `msg-ack-${Date.now() + 1}`,
        sender: "support",
        senderName: "Jianlian 官方客服",
        content: ackMessage,
        createdAt: now,
      },
    ],
  };

  try {
    return await enqueueTicketMutation(async () => {
      const existing = await readAllServerTickets({ forceFresh: true });
      const savedAll = await writeAllServerTickets([readyTicket, ...existing]);
      const owned = savedAll.filter((t) => isTicketOwnedByUser(t, user)).map(sanitizeTicketForCustomer);
      return {
        ticket: sanitizeTicketForCustomer(readyTicket),
        tickets: owned,
        counts: computeTicketCounts(owned),
      };
    });
  } catch (err) {
    removeTicketStoragePathsBestEffort(collectUploadedUrlsForRollback(offloadedImages, offloadedAttachments));
    throw err;
  }
}

async function copyAdminStickerToTicketStorage(
  ticketId: string,
  stickerFileName: string
): Promise<string> {
  const trimmed = stickerFileName.trim();
  if (!trimmed || trimmed.includes("..") || !SAFE_ADMIN_STICKER_FILE_RE.test(trimmed)) {
    throw new Error("无效的收藏表情文件名");
  }
  const service = getSupabaseServiceRoleClient();
  if (!service) {
    throw new Error("附件存储服务暂不可用，请稍后重试");
  }
  const ext = trimmed.split(".").pop()?.toLowerCase() ?? "png";
  const safeExt = ext === "jpeg" ? "jpg" : ext;
  const safeTicketId = /^GD-[A-Z0-9-]+$/.test(ticketId) ? ticketId : "GD-MISC";
  const sourcePath = `${ADMIN_STICKERS_PREFIX}/${trimmed}`;
  const targetPath = `ticket-media/${safeTicketId}/${Date.now()}-${randomUUID()}.${safeExt}`;

  const { error: copyError } = await service.storage
    .from(TICKET_MEDIA_BUCKET)
    .copy(sourcePath, targetPath);
  if (!copyError) {
    return `/api/tickets/media?path=${encodeURIComponent(targetPath)}`;
  }

  // Fallback: download once server-side, validate magic bytes, then upload copy
  const { data: blob, error: dlError } = await service.storage
    .from(TICKET_MEDIA_BUCKET)
    .download(sourcePath);
  if (dlError || !blob) {
    throw new Error("收藏表情不存在或已被删除，请刷新表情列表后重试");
  }
  const buffer = Buffer.from(await blob.arrayBuffer());
  const contentType =
    safeExt === "jpg" ? "image/jpeg" : safeExt === "webp" ? "image/webp" : "image/png";
  const dataUrl = `data:${contentType};base64,${buffer.toString("base64")}`;
  const verified = validateTicketImageDataUrl(dataUrl);
  if (!verified.ok) {
    throw new Error("收藏表情图片内容校验失败，请重新上传");
  }
  const { error: upError } = await service.storage
    .from(TICKET_MEDIA_BUCKET)
    .upload(targetPath, buffer, { contentType, upsert: false });
  if (upError) {
    throw new Error(`发送收藏表情失败：${upError.message}`);
  }
  return `/api/tickets/media?path=${encodeURIComponent(targetPath)}`;
}

async function precheckTicketExistsForUpload(
  ticketId: string,
  user?: { id: string; email?: string | null }
): Promise<boolean> {
  const cachedAll = await readAllServerTickets();
  const cachedHit = cachedAll.find((t) => t.id === ticketId);
  if (cachedHit) {
    return user ? isTicketOwnedByUser(cachedHit, user) : true;
  }
  const freshAll = await readAllServerTickets({ forceFresh: true });
  const freshHit = freshAll.find((t) => t.id === ticketId);
  if (!freshHit) return false;
  return user ? isTicketOwnedByUser(freshHit, user) : true;
}

export async function appendUserServerTicketReply(
  user: { id: string; email?: string | null },
  input: {
    ticketId?: unknown;
    content?: unknown;
    images?: unknown;
    attachments?: unknown;
    replyToMessageId?: unknown;
  }
): Promise<{ ticket: TicketItem; tickets: TicketItem[]; counts: TicketCounts }> {
  const ticketId = typeof input.ticketId === "string" ? input.ticketId.trim() : "";
  const content = typeof input.content === "string" ? input.content.trim().slice(0, 5000) : "";
  const rawImages = sanitizeSubmittedImages(input.images);
  const rawAttachments = sanitizeSubmittedAttachments(input.attachments);

  if (!ticketId) throw new Error("缺少工单编号");
  if (!content && !rawImages?.length && !rawAttachments?.length) throw new Error("请输入回复内容或添加图片/文件附件");

  // Only pre-check before uploading media; pure-text replies avoid an extra DB round-trip.
  if (rawImages?.length || rawAttachments?.length) {
    const canReply = await precheckTicketExistsForUpload(ticketId, user);
    if (!canReply) {
      throw new Error("未找到对应工单或无权操作");
    }
  }

  const images = rawImages
    ? await Promise.all(rawImages.map((u) => offloadDataUrlToPrivateStorage(ticketId, u, { failClosed: true })))
    : undefined;
  const attachments = rawAttachments
    ? await Promise.all(
        rawAttachments.map(async (a) => ({
          ...a,
          url: await offloadDataUrlToPrivateStorage(ticketId, a.url, { failClosed: true }),
        }))
      )
    : undefined;

  try {
    return await enqueueTicketMutation(async () => {
      const existing = await readAllServerTickets({ forceFresh: true });
      const target = existing.find((t) => t.id === ticketId);
      if (!target || !isTicketOwnedByUser(target, user)) {
        throw new Error("未找到对应工单或无权操作");
      }

      const ownedCandidates = [
        target,
        ...existing.filter((t) => t.id !== target.id && isTicketOwnedByUser(t, user)),
      ];
      const replyTo = resolveAuthoritativeReplyQuote(input.replyToMessageId, ownedCandidates, false);

      const now = formatTicketTimestamp();
      const newMsg: TicketMessage = {
        id: `msg-${Date.now()}-${randomUUID().slice(0, 6)}`,
        sender: "user",
        senderName: target.email || user.email || "我",
        content: content || (images?.length ? "（补充附件截图）" : "（补充文件附件）"),
        images,
        attachments,
        createdAt: now,
        ...(replyTo ? { replyTo } : {}),
      };

      const updatedTicket: TicketItem = {
        ...target,
        userId: target.userId || user.id,
        status: "processing",
        resolvedAt: undefined,
        updatedAt: now,
        messages: [...target.messages, newMsg],
      };

      const nextAll = existing.map((t) => (t.id === ticketId ? updatedTicket : t));
      const savedAll = await writeAllServerTickets(nextAll);
      const owned = savedAll.filter((t) => isTicketOwnedByUser(t, user)).map(sanitizeTicketForCustomer);
      return {
        ticket: sanitizeTicketForCustomer(updatedTicket),
        tickets: owned,
        counts: computeTicketCounts(owned),
      };
    });
  } catch (err) {
    removeTicketStoragePathsBestEffort(collectUploadedUrlsForRollback(images, attachments));
    throw err;
  }
}

export async function markTicketMessagesRead(
  reader: { role: "user" | "support"; id: string; email?: string | null },
  input: unknown,
) {
  if (!Array.isArray(input) || input.length === 0 || input.length > 100) throw new Error("无效的已读请求");
  const grouped = new Map<string, Set<string>>();
  for (const entry of input) {
    if (!entry || typeof entry.ticketId !== "string" || typeof entry.messageId !== "string" ||
        entry.ticketId.length > 128 || entry.messageId.length > 128) throw new Error("无效的消息编号");
    const ids = grouped.get(entry.ticketId) ?? new Set<string>();
    ids.add(entry.messageId);
    grouped.set(entry.ticketId, ids);
  }
  return enqueueTicketMutation(async () => {
    const existing = await readAllServerTickets({ forceFresh: true });
    const readAt = new Date().toISOString();
    const next = existing.map(ticket => {
      const ids = grouped.get(ticket.id);
      if (!ids || (reader.role === "user" && !isTicketOwnedByUser(ticket, reader))) return ticket;
      return applyTicketReceipts(ticket, ids, reader.role, readAt);
    });
    if (next.some((ticket, index) => ticket !== existing[index])) {
      await writeAllServerTickets(next, reader.role === "support" ? reader.id : null);
      if (reader.role === "user") {
        const readTicketIds = next
          .filter(
            (ticket, index) =>
              ticket !== existing[index] &&
              !ticket.hasUnreadReply &&
              !ticket.messages.some((m) => isUnreadMessage(m, "user"))
          )
          .map((ticket) => ticket.id);
        if (readTicketIds.length > 0) {
          void cancelPendingTicketReplyEmails(readTicketIds).catch(() => undefined);
        }
      }
    }
    return { readAt };
  });
}

export async function adminReplyServerTicket(
  adminUserId: string,
  input: {
    ticketId?: unknown;
    content?: unknown;
    images?: unknown;
    attachments?: unknown;
    stickerFileName?: unknown;
    replyToMessageId?: unknown;
    markCompleted?: boolean;
  }
): Promise<{ ticket: TicketItem; tickets: TicketItem[]; counts: TicketCounts }> {
  const ticketId = typeof input.ticketId === "string" ? input.ticketId.trim() : "";
  const content = typeof input.content === "string" ? input.content.trim().slice(0, 8000) : "";
  const rawImages = sanitizeSubmittedImages(input.images);
  const rawAttachments = sanitizeSubmittedAttachments(input.attachments);
  const stickerFileName =
    typeof input.stickerFileName === "string" ? input.stickerFileName.trim() : "";

  if (!ticketId) throw new Error("缺少工单编号");
  if (stickerFileName && (stickerFileName.includes("..") || !SAFE_ADMIN_STICKER_FILE_RE.test(stickerFileName))) {
    throw new Error("无效的收藏表情文件名");
  }
  if (!content && !rawImages?.length && !rawAttachments?.length && !stickerFileName) {
    throw new Error("请输入官方答复内容或添加图片/文件附件");
  }

  // Only pre-check before uploading media or copying a sticker; pure-text replies avoid an extra DB round-trip.
  if (rawImages?.length || rawAttachments?.length || stickerFileName) {
    const exists = await precheckTicketExistsForUpload(ticketId);
    if (!exists) {
      throw new Error("未找到对应工单");
    }
  }

  const uploadedImages = rawImages
    ? await Promise.all(rawImages.map((u) => offloadDataUrlToPrivateStorage(ticketId, u, { failClosed: true })))
    : [];
  const copiedStickerUrl = stickerFileName
    ? await copyAdminStickerToTicketStorage(ticketId, stickerFileName)
    : null;
  const mergedImages = [
    ...uploadedImages,
    ...(copiedStickerUrl ? [copiedStickerUrl] : []),
  ].slice(0, MAX_IMAGES_PER_ENTRY);
  const images = mergedImages.length > 0 ? mergedImages : undefined;
  const attachments = rawAttachments
    ? await Promise.all(
        rawAttachments.map(async (a) => ({
          ...a,
          url: await offloadDataUrlToPrivateStorage(ticketId, a.url, { failClosed: true }),
        }))
      )
    : undefined;

  let result: { ticket: TicketItem; tickets: TicketItem[]; counts: TicketCounts; newMsg: TicketMessage };
  try {
    result = await enqueueTicketMutation(async () => {
      const existing = await readAllServerTickets({ forceFresh: true });
      const target = existing.find((t) => t.id === ticketId);
      if (!target) {
        throw new Error("未找到对应工单");
      }

      const targetConvKey = conversationKey(target);
      const sameConvCandidates = [
        target,
        ...existing.filter((t) => t.id !== target.id && conversationKey(t) === targetConvKey),
      ];
      const replyTo = resolveAuthoritativeReplyQuote(input.replyToMessageId, sameConvCandidates, true);

      const now = formatTicketTimestamp();
      const newMsg: TicketMessage = {
        id: `admin-reply-${Date.now()}-${randomUUID().slice(0, 6)}`,
        sender: "support",
        senderName: "Jianlian 官方客服",
        content: content || (images?.length ? "（已发送图片附件）" : "（已发送文件附件）"),
        images,
        attachments,
        createdAt: now,
        ...(replyTo ? { replyTo } : {}),
      };

      const shouldComplete = input.markCompleted === true;
      const updatedTicket: TicketItem = {
        ...target,
        status: shouldComplete ? "completed" : target.status,
        resolvedAt: shouldComplete ? target.resolvedAt ?? now : target.resolvedAt,
        updatedAt: now,
        hasUnreadReply: true,
        messages: [...target.messages, newMsg],
      };

      const nextAll = existing.map((t) => (t.id === ticketId ? updatedTicket : t));
      const savedAll = await writeAllServerTickets(nextAll, adminUserId);
      return {
        ticket: updatedTicket,
        tickets: savedAll,
        counts: computeTicketCounts(savedAll),
        newMsg,
      };
    });
  } catch (err) {
    removeTicketStoragePathsBestEffort(collectUploadedUrlsForRollback(images, attachments));
    throw err;
  }

  void enqueueTicketReplyEmailNotification(result.ticket, result.newMsg).catch(() => undefined);

  return {
    ticket: result.ticket,
    tickets: result.tickets,
    counts: result.counts,
  };
}

export async function adminUpdateServerTicket(
  adminUserId: string,
  input: {
    ticketId?: unknown;
    isFlagged?: unknown;
    status?: unknown;
  }
): Promise<{ ticket: TicketItem; tickets: TicketItem[]; counts: TicketCounts }> {
  const ticketId = typeof input.ticketId === "string" ? input.ticketId.trim() : "";
  if (!ticketId) throw new Error("缺少工单编号");

  return enqueueTicketMutation(async () => {
    const existing = await readAllServerTickets({ forceFresh: true });
    const target = existing.find((t) => t.id === ticketId);
    if (!target) {
      throw new Error("未找到对应工单");
    }

    const now = formatTicketTimestamp();
    const status = input.status === "processing" || input.status === "completed" ? input.status : target.status;
    const updatedTicket: TicketItem = {
      ...target,
      ...(typeof input.isFlagged === "boolean" ? { isFlagged: input.isFlagged } : {}),
      status,
      resolvedAt: input.status === "completed" ? target.resolvedAt ?? now : status === "processing" ? undefined : target.resolvedAt,
      updatedAt: now,
    };

    const nextAll = existing.map((t) => (t.id === ticketId ? updatedTicket : t));
    const savedAll = await writeAllServerTickets(nextAll, adminUserId);
    return {
      ticket: updatedTicket,
      tickets: savedAll,
      counts: computeTicketCounts(savedAll),
    };
  });
}

export async function modifyUserServerTicketMessage(
  user: { id: string; email?: string | null },
  input: {
    ticketId?: unknown;
    messageId?: unknown;
    mode: "recall" | "delete";
  }
): Promise<{ ticket: TicketItem; tickets: TicketItem[]; counts: TicketCounts }> {
  const ticketId = typeof input.ticketId === "string" ? input.ticketId.trim() : "";
  const messageId = typeof input.messageId === "string" ? input.messageId.trim() : "";
  if (!ticketId || !messageId) throw new Error("缺少工单或消息编号");

  return enqueueTicketMutation(async () => {
    const existing = await readAllServerTickets({ forceFresh: true });
    const target = existing.find((t) => t.id === ticketId);
    if (!target || !isTicketOwnedByUser(target, user)) {
      throw new Error("未找到对应工单或无权操作");
    }

    const msg = target.messages.find((m) => m.id === messageId);
    if (!msg) throw new Error("未找到对应消息");
    if (msg.sender !== "user") {
      throw new Error("仅支持撤回或删除您本人发送的消息");
    }

    const now = formatTicketTimestamp();
    const nextMessages = target.messages.map((m) => {
      if (m.id !== messageId) return m;
      const preservedContent = m.originalContent ?? m.content;
      const preservedImages = m.originalImages ?? m.images;
      const preservedAttachments = m.originalAttachments ?? m.attachments;

      if (input.mode === "recall") {
        return {
          ...m,
          content: "",
          images: undefined,
          attachments: undefined,
          recalled: true,
          recalledAt: now,
          recalledBy: "user" as const,
          originalContent: preservedContent,
          ...(preservedImages ? { originalImages: preservedImages } : {}),
          ...(preservedAttachments ? { originalAttachments: preservedAttachments } : {}),
        };
      }

      // 客户删除消息：客户端视图隐藏，但后台保留完整原始内容与“客户已删除”审计标记
      return {
        ...m,
        deletedByUser: true,
        deletedAt: now,
        originalContent: preservedContent,
        ...(preservedImages ? { originalImages: preservedImages } : {}),
        ...(preservedAttachments ? { originalAttachments: preservedAttachments } : {}),
      };
    });

    const updatedTicket: TicketItem = {
      ...target,
      updatedAt: now,
      messages: nextMessages,
      hasUnreadReply: Boolean(target.hasUnreadReply && nextMessages.some(message => isUnreadMessage(message, "user"))),
    };

    const nextAll = existing.map((t) => (t.id === ticketId ? updatedTicket : t));
    const savedAll = await writeAllServerTickets(nextAll);
    const owned = savedAll.filter((t) => isTicketOwnedByUser(t, user)).map(sanitizeTicketForCustomer);
    return {
      ticket: sanitizeTicketForCustomer(updatedTicket),
      tickets: owned,
      counts: computeTicketCounts(owned),
    };
  });
}

export async function adminModifyServerTicketMessage(
  adminUserId: string,
  input: {
    ticketId?: unknown;
    messageId?: unknown;
    mode: "recall" | "delete";
  }
): Promise<{ ticket: TicketItem; tickets: TicketItem[]; counts: TicketCounts }> {
  const ticketId = typeof input.ticketId === "string" ? input.ticketId.trim() : "";
  const messageId = typeof input.messageId === "string" ? input.messageId.trim() : "";
  if (!ticketId || !messageId) throw new Error("缺少工单或消息编号");

  return enqueueTicketMutation(async () => {
    const existing = await readAllServerTickets({ forceFresh: true });
    const target = existing.find((t) => t.id === ticketId);
    if (!target) throw new Error("未找到对应工单");

    const msg = target.messages.find((m) => m.id === messageId);
    if (!msg) throw new Error("未找到对应消息");

    const now = formatTicketTimestamp();
    const nextMessages =
      input.mode === "recall"
        ? target.messages.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  content: "",
                  images: undefined,
                  attachments: undefined,
                  recalled: true,
                  recalledAt: now,
                  recalledBy: "support" as const,
                  originalContent: m.originalContent ?? m.content,
                  ...((m.originalImages ?? m.images) ? { originalImages: m.originalImages ?? m.images } : {}),
                  ...((m.originalAttachments ?? m.attachments)
                    ? { originalAttachments: m.originalAttachments ?? m.attachments }
                    : {}),
                }
              : m
          )
        : target.messages.filter((m) => m.id !== messageId);

    const previousMediaPaths = collectTicketStoragePaths(existing);
    const updatedTicket: TicketItem = {
      ...target,
      updatedAt: now,
      messages: nextMessages,
      hasUnreadReply: Boolean(target.hasUnreadReply && nextMessages.some(message => isUnreadMessage(message, "user"))),
    };

    const nextAll = existing.map((t) => (t.id === ticketId ? updatedTicket : t));
    const savedAll = await writeAllServerTickets(nextAll, adminUserId, previousMediaPaths);
    return {
      ticket: updatedTicket,
      tickets: savedAll,
      counts: computeTicketCounts(savedAll),
    };
  });
}
