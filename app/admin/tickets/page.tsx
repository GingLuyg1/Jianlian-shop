"use client";

import { useTicketReceipts } from "@/hooks/use-ticket-receipts";
import { isUnreadMessage, isPureImageTicketMessage, conversationKey, conversationMessages, groupConversations } from "@/lib/tickets/types";

import React, { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Bookmark,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Headphones,
  Mail,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  X,
} from "lucide-react";
import { toast } from "sonner";

import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminEmptyState from "@/components/admin/AdminEmptyState";
import { AdminListSurface } from "@/components/admin/v2/AdminList";
import AdminStatusBadge from "@/components/admin/v2/AdminStatusBadge";
import TicketCustomerContextPanel, {
  getTicketPriorityTone,
  getTicketStatusLabel,
  getTicketStatusTone,
} from "@/components/admin/tickets/TicketCustomerContextPanel";
import ChatMessageContextMenu, { type ChatContextMenuState } from "@/components/support/ChatMessageContextMenu";
import { ChatEmojiPickerPopover } from "@/components/support/ChatEmojiPickerPopover";
import {
  ChatComposerReplyBar,
  ChatMessageReplyBubble,
  ChatQuickReplyButton,
} from "@/components/support/ChatReplyQuote";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import {
  compressTicketImageFile,
  formatCompactBytes,
} from "@/lib/tickets/client-image-compress";
import {
  TICKET_TYPES,
  TICKET_PRIORITIES,
  TICKET_ALLOWED_ATTACHMENT_ACCEPT,
  TICKET_MAX_FILE_BYTES,
  classifyTicketFile,
  normalizeTicketDataUrl,
  isExcelAttachment,
  formatAttachmentSize,
  buildMessageReplyExcerpt,
  clearLegacyLocalTickets,
  type TicketAttachment,
  type TicketItem,
  type TicketMessage,
  type TicketMessageReplyQuote,
  type TicketStatus,
} from "@/lib/tickets/types";

type AdminTicketTab = "all" | "processing" | "completed" | "flagged";

function toAdminTicketMediaSrc(value: string): string {
  const trimmed = String(value ?? "").trim();
  if (/^\/api\/tickets\/media\?/i.test(trimmed)) {
    return `/api/admin/tickets/media${trimmed.slice("/api/tickets/media".length)}`;
  }
  return trimmed;
}

function isSafeAdminTicketImageSrc(value: string): boolean {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return false;
  return (
    /^\/api\/admin\/tickets\/media\?/i.test(trimmed) ||
    /^\/api\/tickets\/media\?/i.test(trimmed) ||
    /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(trimmed) ||
    /^blob:/i.test(trimmed)
  );
}

export default function AdminTicketsPage() {
  const searchParams = useSearchParams();
  const initialUrlTicketId = searchParams.get("ticket") || searchParams.get("ticketId") || null;
  const initialUrlQuery = searchParams.get("q") || "";
  const rawInitialTab = searchParams.get("tab");
  const initialTab: AdminTicketTab =
    rawInitialTab === "processing" || rawInitialTab === "completed" || rawInitialTab === "flagged"
      ? rawInitialTab
      : "all";

  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(initialUrlTicketId);
  const [activeTab, setActiveTab] = useState<AdminTicketTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState(initialUrlQuery);
  const [showContextPanel, setShowContextPanel] = useState(true);

  // 回复表单状态
  const [replyText, setReplyText] = useState("");
  const [replyImages, setReplyImages] = useState<string[]>([]);
  const [replyAttachments, setReplyAttachments] = useState<TicketAttachment[]>([]);
  const [replyTarget, setReplyTarget] = useState<TicketMessageReplyQuote | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [submittingReply, setSubmittingReply] = useState(false);
  const [contextMenu, setContextMenu] = useState<ChatContextMenuState | null>(null);
  const [modifyingMsgId, setModifyingMsgId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const ticketsRef = useRef<TicketItem[]>([]);
  ticketsRef.current = tickets;

  const startReplyToMessage = useCallback((msg: TicketMessage, fallbackEmail?: string) => {
    if (msg.recalled || msg.id.startsWith("optimistic-")) return;
    setReplyTarget({
      messageId: msg.id,
      sender: msg.sender,
      senderName:
        msg.sender === "support"
          ? msg.senderName || "Jianlian 官方客服"
          : msg.senderName || fallbackEmail || "客户",
      excerpt: buildMessageReplyExcerpt(msg, 120),
    });
    window.requestAnimationFrame(() => replyTextareaRef.current?.focus());
  }, []);

  const jumpToMessage = useCallback((messageId: string) => {
    const el = document.querySelector<HTMLElement>(`[data-admin-msg-id="${CSS.escape(messageId)}"]`);
    if (!el) {
      toast.info("原消息不在当前会话视图中");
      return;
    }
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedMsgId(messageId);
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMsgId((curr) => (curr === messageId ? null : curr));
      highlightTimerRef.current = null;
    }, 1600);
  }, []);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const handleCopyMessageContent = useCallback(async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      toast.success("已复制消息内容");
    } catch {
      toast.error("复制失败，请手动复制");
    }
  }, []);

  const handleAdminMessageModify = useCallback(async (ticketId: string, messageId: string, mode: "recall" | "delete") => {
    if (messageId.startsWith("optimistic-")) {
      toast.info("消息正在发送中，请稍候片刻再操作");
      return;
    }
    const prevSnapshot = ticketsRef.current;
    setModifyingMsgId(messageId);
    setTickets((prev) =>
      prev.map((t) => {
        if (t.id !== ticketId) return t;
        return {
          ...t,
          messages:
            mode === "recall"
              ? t.messages.map((m) =>
                  m.id === messageId
                    ? {
                        ...m,
                        content: "",
                        images: undefined,
                        attachments: undefined,
                        recalled: true,
                        recalledBy: "support" as const,
                        originalContent: m.originalContent ?? m.content,
                        ...((m.originalImages ?? m.images) ? { originalImages: m.originalImages ?? m.images } : {}),
                        ...((m.originalAttachments ?? m.attachments)
                          ? { originalAttachments: m.originalAttachments ?? m.attachments }
                          : {}),
                      }
                    : m
                )
              : t.messages.filter((m) => m.id !== messageId),
        };
      })
    );
    try {
      const res = await fetch("/api/admin/tickets", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: mode === "recall" ? "recall_message" : "delete_message",
          ticketId,
          messageId,
        }),
      });
      const data = (await res.json().catch(() => null)) as { tickets?: TicketItem[]; error?: string } | null;
      if (!res.ok) {
        setTickets(prevSnapshot);
        toast.error(data?.error || (mode === "recall" ? "撤回消息失败" : "删除消息失败"));
        return;
      }
      if (data && Array.isArray(data.tickets)) {
        setTickets(data.tickets);
      }
      toast.success(mode === "recall" ? "已撤回该条消息" : "已删除该条消息");
    } catch {
      setTickets(prevSnapshot);
      toast.error("网络异常，请稍后重试");
    } finally {
      setModifyingMsgId((curr) => (curr === messageId ? null : curr));
    }
  }, []);

  const loadingRef = useRef(false);
  const lastRevisionRef = useRef<number | null>(null);
  const appliedParams = useRef<string | null>(null);
  const loadTicketsFromServer = useCallback(async (quiet = false) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    const before = ticketsRef.current;
    if (!quiet) setLoadingTickets(true);
    try {
      clearLegacyLocalTickets();
      const revQuery = quiet && lastRevisionRef.current ? `?sinceRev=${lastRevisionRef.current}` : "";
      const response = await fetch(`/api/admin/tickets${revQuery}`, { cache: "no-store" });
      if (!response.ok) {
        if (!quiet) toast.error("工单列表加载失败，请刷新重试");
        return;
      }
      const data = (await response.json()) as {
        unchanged?: boolean;
        revision?: number;
        tickets?: TicketItem[];
      };
      if (typeof data.revision === "number" && Number.isFinite(data.revision)) {
        lastRevisionRef.current = data.revision;
      }
      if (data.unchanged) return;
      const loaded = Array.isArray(data.tickets) ? data.tickets : [];
      if (before !== ticketsRef.current) return;
      setTickets(loaded);
      setSelectedTicketId((prev) => {
        if (prev && loaded.some((t) => t.id === prev)) return prev;
        return null;
      });
    } catch {
      if (!quiet) toast.error("工单列表加载失败，请稍后重试");
    } finally {
      loadingRef.current = false;
      if (!quiet) setLoadingTickets(false);
    }
  }, []);

  useEffect(() => {
    void loadTicketsFromServer();
  }, [loadTicketsFromServer]);

  useEffect(() => {
    if (!tickets.length || appliedParams.current === searchParams.toString()) return;
    appliedParams.current = searchParams.toString();
    const paramTicket = searchParams.get("ticket") || searchParams.get("ticketId");
    const paramQuery = searchParams.get("q");
    const paramTab = searchParams.get("tab");
    if (paramTab === "all" || paramTab === "processing" || paramTab === "completed" || paramTab === "flagged") {
      setActiveTab(paramTab);
    }
    if (paramQuery !== null) {
      setSearchQuery(paramQuery);
    }
    if (paramTicket && tickets.some((item) => item.id === paramTicket)) {
      setSelectedTicketId(paramTicket);
    }
  }, [searchParams, tickets]);

  useEffect(() => {
    if (submittingReply || modifyingMsgId) return;
    const refresh = () => {
      if (!document.hidden) void loadTicketsFromServer(true);
    };
    // Incremental sinceRev polling every 10s; unchanged responses return ~30 bytes and skip re-render.
    const timer = window.setInterval(refresh, 10000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [loadTicketsFromServer, submittingReply, modifyingMsgId]);

  const syncAdminTicketsState = (newTickets: TicketItem[]) => {
    setTickets(newTickets);
    try {
      window.dispatchEvent(new Event("jianlian-admin-badges-updated"));
    } catch {}
  };

  const currentTicket = useMemo(() => {
    return tickets.find((t) => t.id === selectedTicketId) || null;
  }, [tickets, selectedTicketId]);

  const conversations = useMemo(() => groupConversations(tickets), [tickets]);
  const activeGroup = currentTicket ? conversationKey(currentTicket) : "";
  const sources = useMemo(() => conversations.get(activeGroup) ?? [], [conversations, activeGroup]);
  const timeline = useMemo(() => conversationMessages(sources), [sources]);
  useTicketReceipts("admin", currentTicket?.id, tickets, setTickets, "mark_read");

  const followLatest = useRef(true);
  useEffect(() => {
    followLatest.current = true;
    setReplyTarget(null);
    messagesEndRef.current?.scrollIntoView({ block: "nearest" });
  }, [activeGroup]);
  useEffect(() => {
    if (followLatest.current) messagesEndRef.current?.scrollIntoView({ block: "nearest" });
  }, [timeline.length]);

  const selectSource = useCallback(
    (ticket: TicketItem) => {
      if (submittingReply || ticket.id === selectedTicketId) return;
      if (replyText.trim() || replyImages.length || replyAttachments.length) {
        toast.warning("请先发送或清空当前草稿，再切换回复对象");
        return;
      }
      setContextMenu(null);
      setSelectedTicketId(ticket.id);
    },
    [replyAttachments.length, replyImages.length, replyText, selectedTicketId, submittingReply]
  );

  const stats = useMemo(() => {
    const groups = Array.from(conversations.values());
    return {
      all: groups.length,
      processing: groups.filter((group) => group.some((t) => t.status === "processing")).length,
      completed: groups.filter((group) => group.every((t) => t.status === "completed")).length,
      flagged: groups.filter((group) => group.some((t) => t.isFlagged)).length,
    };
  }, [conversations]);

  const filteredTickets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return Array.from(conversations.values()).flatMap((group) => {
      const pending = group.some((ticket) => ticket.status === "processing");
      if ((activeTab === "completed" && pending) || (activeTab === "processing" && !pending)) return [];
      const match = group.filter(
        (ticket) =>
          (activeTab !== "flagged" || ticket.isFlagged) &&
          (!query ||
            [ticket.id, ticket.email, ticket.title, ticket.orderNo].some((value) =>
              value?.toLowerCase().includes(query)
            ))
      );
      const target = match.find((ticket) => ticket.status === "processing") ?? match[0];
      return target ? [target] : [];
    });
  }, [conversations, activeTab, searchQuery]);

  const getNowFormatted = () => {
    const d = new Date();
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };

  // 粘贴图片支持 (Ctrl+V)：单次粘贴仅取一张图片并阻止冒泡，避免重复粘贴两张
  const handlePasteImages = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf("image") !== -1) {
        e.preventDefault();
        e.stopPropagation();
        const file = items[i].getAsFile();
        if (!file) continue;
        const classified = classifyTicketFile(file.name || "screenshot.png", file.type);
        if (!classified || classified.kind !== "image") {
          toast.error("粘贴的截图仅支持 PNG / JPG / WebP 格式");
          break;
        }
        void compressTicketImageFile(file)
          .then((result) => {
            setReplyImages((prev) => (prev.length < 6 ? [...prev, result.dataUrl] : prev));
            toast.success(
              result.compressed
                ? `已自动压缩并粘贴截图（${formatCompactBytes(result.originalBytes)} → ${formatCompactBytes(result.finalBytes)}）`
                : "已粘贴图片附件"
            );
          })
          .catch((err) => {
            toast.error(err instanceof Error ? err.message : "图片压缩失败，请重试");
          });
        break;
      }
    }
  };

  // 上传图片或文件附件（支持 PNG/JPG/WebP 图片及 PDF 文件）
  const handleAttachmentFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    Array.from(files).forEach((file) => {
      const classified = classifyTicketFile(file.name, file.type);
      if (!classified) {
        toast.error(`不支持的附件类型：${file.name}（仅支持 PNG / JPG / WebP 图片及 PDF 文件）`);
        return;
      }
      if (classified.kind === "image") {
        void compressTicketImageFile(file)
          .then((result) => {
            setReplyImages((prev) => (prev.length < 6 ? [...prev, result.dataUrl] : prev));
            toast.success(
              result.compressed
                ? `已自动压缩并添加图片：${file.name}（${formatCompactBytes(result.originalBytes)} → ${formatCompactBytes(result.finalBytes)}）`
                : `已添加图片：${file.name}`
            );
          })
          .catch((err) => {
            toast.error(err instanceof Error ? err.message : `图片处理失败：${file.name}`);
          });
        return;
      }
      if (file.size > TICKET_MAX_FILE_BYTES) {
        toast.error(`PDF 附件 ${file.name} 超过 5MB 限制`);
        return;
      }
      const reader = new FileReader();
      reader.onload = (event) => {
        const rawBase64 = event.target?.result as string;
        if (!rawBase64) return;
        const normalizedUrl = normalizeTicketDataUrl(rawBase64, classified.mimeType);
        setReplyAttachments((prev) =>
          prev.length < 6
            ? [...prev, { name: file.name, url: normalizedUrl, mimeType: classified.mimeType, size: file.size }]
            : prev
        );
        toast.success(`已添加文件附件：${file.name}`);
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

  const handleInsertQuickReply = useCallback((content: string) => {
    setReplyText((prev) => (prev.trim() ? `${prev.trimEnd()}\n${content}` : content));
    window.requestAnimationFrame(() => replyTextareaRef.current?.focus());
    toast.success("已插入快捷回复模板");
  }, []);

  const insertEmojiIntoReply = useCallback((text: string) => {
    setReplyText((prev) => `${prev}${text}`);
    window.requestAnimationFrame(() => replyTextareaRef.current?.focus());
  }, []);

  const handleSendStickerDirect = useCallback(
    async (sticker: { fileName: string; previewUrl: string }) => {
      if (!currentTicket || submittingReply) return;
      const ticketId = currentTicket.id;
      const prevSnapshot = ticketsRef.current;
      const optimisticId = `optimistic-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const nowStr = getNowFormatted();

      setSubmittingReply(true);
      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticketId
            ? {
                ...t,
                updatedAt: nowStr,
                hasUnreadReply: true,
                messages: [
                  ...t.messages,
                  {
                    id: optimisticId,
                    sender: "support" as const,
                    senderName: "Jianlian 官方客服",
                    content: "（已发送图片附件）",
                    images: [sticker.previewUrl],
                    createdAt: nowStr,
                  },
                ],
              }
            : t
        )
      );

      try {
        const response = await fetch("/api/admin/tickets", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ticketId,
            content: "",
            stickerFileName: sticker.fileName,
          }),
        });
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
          revision?: number;
          tickets?: TicketItem[];
        };
        if (!response.ok || !Array.isArray(payload.tickets)) {
          setTickets(prevSnapshot);
          toast.error(payload.error || `发送表情包失败（HTTP ${response.status}）`);
          return;
        }
        if (typeof payload.revision === "number" && Number.isFinite(payload.revision)) {
          lastRevisionRef.current = payload.revision;
        }
        setTickets(payload.tickets);
        toast.success("表情包已发送");
      } catch (err) {
        setTickets(prevSnapshot);
        toast.error(err instanceof Error ? `发送表情包失败：${err.message}` : "发送表情包失败，请重试");
      } finally {
        setSubmittingReply(false);
      }
    },
    [currentTicket, submittingReply]
  );

  // 发送官方答复后自动将工单显示为「已处理」（标记状态保持不变；客户再次回复会自动回到待处理）。
  const handleAdminReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentTicket || submittingReply) return;
    const text = replyText.trim();
    if (!text && replyImages.length === 0 && replyAttachments.length === 0) {
      toast.error("请输入官方答复内容或添加图片/文件附件");
      return;
    }

    const ticketId = currentTicket.id;
    const prevSnapshot = ticketsRef.current;
    const prevText = replyText;
    const prevImages = replyImages;
    const prevAttachments = replyAttachments;
    const prevReplyTarget = replyTarget;
    const optimisticId = `optimistic-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nowStr = getNowFormatted();

    setSubmittingReply(true);
    setReplyText("");
    setReplyImages([]);
    setReplyAttachments([]);
    setReplyTarget(null);
    setTickets((prev) =>
      prev.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              updatedAt: nowStr,
              hasUnreadReply: true,
              messages: [
                ...t.messages,
                {
                  id: optimisticId,
                  sender: "support" as const,
                  senderName: "Jianlian 官方客服",
                  content: text || (prevImages.length > 0 ? "（已发送图片附件）" : "（已发送文件附件）"),
                  images: prevImages.length > 0 ? prevImages : undefined,
                  attachments: prevAttachments.length > 0 ? prevAttachments : undefined,
                  ...(prevReplyTarget ? { replyTo: prevReplyTarget } : {}),
                  createdAt: nowStr,
                },
              ],
            }
          : t
      )
    );

    try {
      const response = await fetch("/api/admin/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticketId,
          content: text,
          images: prevImages.length > 0 ? prevImages : undefined,
          attachments: prevAttachments.length > 0 ? prevAttachments : undefined,
          replyToMessageId: prevReplyTarget?.messageId,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        revision?: number;
        tickets?: TicketItem[];
      };
      if (!response.ok || !Array.isArray(payload.tickets)) {
        setTickets(prevSnapshot);
        setReplyText(prevText);
        setReplyImages(prevImages);
        setReplyAttachments(prevAttachments);
        setReplyTarget(prevReplyTarget);
        toast.error(payload.error || "发送官方答复失败，请重试");
        return;
      }
      if (typeof payload.revision === "number" && Number.isFinite(payload.revision)) {
        lastRevisionRef.current = payload.revision;
      }
      syncAdminTicketsState(payload.tickets);
      toast.success(`已回复工单【${ticketId}】`);
    } catch {
      setTickets(prevSnapshot);
      setReplyText(prevText);
      setReplyImages(prevImages);
      setReplyAttachments(prevAttachments);
      setReplyTarget(prevReplyTarget);
      toast.error("网络异常，发送官方答复失败");
    } finally {
      setSubmittingReply(false);
    }
  };

  const handleToggleFlag = async () => {
    if (!currentTicket) return;
    const nextFlag = !currentTicket.isFlagged;
    try {
      const response = await fetch("/api/admin/tickets", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticketId: currentTicket.id,
          isFlagged: nextFlag,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        tickets?: TicketItem[];
      };
      if (!response.ok || !Array.isArray(payload.tickets)) {
        toast.error(payload.error || "更新标记状态失败");
        return;
      }
      syncAdminTicketsState(payload.tickets);
      toast.success(nextFlag ? "已标记此工单（已收录至「标记」选项卡）" : "已取消对该工单的标记");
    } catch {
      toast.error("网络异常，更新标记状态失败");
    }
  };

  const handleToggleStatus = async () => {
    if (!currentTicket) return;
    const nextStatus: TicketStatus = currentTicket.status === "completed" ? "processing" : "completed";
    try {
      const response = await fetch("/api/admin/tickets", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticketId: currentTicket.id,
          status: nextStatus,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        tickets?: TicketItem[];
      };
      if (!response.ok || !Array.isArray(payload.tickets)) {
        toast.error(payload.error || "更新工单状态失败");
        return;
      }
      syncAdminTicketsState(payload.tickets);
      toast.success(nextStatus === "completed" ? "已将工单标记为已处理" : "已将工单恢复为处理中");
    } catch {
      toast.error("网络异常，更新工单状态失败");
    }
  };

  const handleCopy = useCallback((val: string, label: string) => {
    navigator.clipboard?.writeText(val);
    toast.success(`已复制 ${label}`);
  }, []);

  const tabItems: ReadonlyArray<{
    key: AdminTicketTab;
    label: string;
    count: number;
    icon: typeof MessageSquare;
    activeClass: string;
  }> = [
    { key: "all", label: "全部", count: stats.all, icon: MessageSquare, activeClass: "text-slate-950" },
    { key: "processing", label: "待处理", count: stats.processing, icon: Clock, activeClass: "text-rose-700" },
    { key: "completed", label: "已处理", count: stats.completed, icon: CheckCircle2, activeClass: "text-emerald-700" },
    { key: "flagged", label: "标记", count: stats.flagged, icon: Bookmark, activeClass: "text-amber-700" },
  ];

  return (
    <AdminPageShell
      variant="v2"
      title="工单处理工作台"
      description="三栏一体化客服工单中心：左栏会话筛选、中栏实时消息流与回复、右栏客户上下文与快捷话术"
      actions={
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadTicketsFromServer()}
            disabled={loadingTickets}
            className="h-9 gap-1.5 rounded-xl bg-white/85 text-xs"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loadingTickets && "animate-spin")} />
            <span>{loadingTickets ? "同步中..." : "刷新"}</span>
          </Button>
          {currentTicket ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowContextPanel((v) => !v)}
              className="hidden h-9 gap-1.5 rounded-xl bg-white/85 text-xs xl:inline-flex"
              title={showContextPanel ? "收起右侧客户信息栏" : "展开右侧客户信息栏"}
            >
              {showContextPanel ? (
                <>
                  <PanelRightClose className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">收起客户栏</span>
                </>
              ) : (
                <>
                  <PanelRightOpen className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">展开客户栏</span>
                </>
              )}
            </Button>
          ) : null}
        </div>
      }
    >
      <AdminListSurface className="min-h-0 flex-1 overflow-hidden p-0">
        <div
          data-testid="admin-tickets-workbench"
          className={cn(
            "grid h-full min-h-0 flex-1 grid-cols-1",
            currentTicket && showContextPanel
              ? "lg:grid-cols-[296px_minmax(0,1fr)] xl:grid-cols-[308px_minmax(0,1fr)_296px]"
              : "lg:grid-cols-[308px_minmax(0,1fr)]"
          )}
        >
          {/* 左栏：紧凑工单 / 会话列表（含状态筛选与搜索） */}
          <div className="flex h-full min-h-0 flex-col overflow-hidden border-r border-slate-200/80 bg-slate-50/55">
            <div className="shrink-0 space-y-2.5 border-b border-slate-200/80 bg-white/75 p-3">
              {/* 状态筛选胶囊 */}
              <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1">
                {tabItems.map((item) => {
                  const active = activeTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setActiveTab(item.key)}
                      className={cn(
                        "flex flex-col items-center justify-center rounded-lg px-1 py-1.5 text-[11px] font-semibold transition-all cursor-pointer",
                        active
                          ? cn("bg-white shadow-2xs ring-1 ring-slate-200/80", item.activeClass)
                          : "text-slate-500 hover:text-slate-900"
                      )}
                    >
                      <span className="leading-tight">{item.label}</span>
                      <span className="mt-0.5 font-mono text-[10px] opacity-80">{item.count}</span>
                    </button>
                  );
                })}
              </div>

              {/* 搜索框 */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索工单号 / 邮箱 / 标题 / 订单"
                  className="h-8 rounded-xl border-slate-200/90 bg-white pl-8 pr-7 text-xs shadow-none"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="清空搜索"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span className="font-medium">会话列表 ({filteredTickets.length})</span>
                <span className="text-[10px]">10s 自动同步</span>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
              {loadingTickets && filteredTickets.length === 0 ? (
                <div className="flex h-56 flex-col items-center justify-center p-4 text-center">
                  <RefreshCw className="mb-2 h-5 w-5 animate-spin text-slate-300" />
                  <p className="text-xs font-medium text-slate-500">正在同步服务端工单…</p>
                </div>
              ) : filteredTickets.length === 0 ? (
                <AdminEmptyState
                  icon={<Headphones className="h-5 w-5" />}
                  title="暂无匹配的工单"
                  description="可切换状态标签或清空关键词重试"
                  className="min-h-[220px] border-0 bg-transparent shadow-none"
                />
              ) : (
                filteredTickets.map((t) => {
                  const group = conversations.get(conversationKey(t)) ?? [t];
                  const isSelected = activeGroup === conversationKey(t);
                  const unread = group.reduce(
                    (sum, item) => sum + item.messages.filter((m) => isUnreadMessage(m, "support")).length,
                    0
                  );
                  const typeObj = TICKET_TYPES.find((item) => item.value === t.type);
                  const prioObj = TICKET_PRIORITIES.find((p) => p.value === t.priority);

                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => selectSource(t)}
                      className={cn(
                        "w-full rounded-xl border p-2.5 text-left transition-all cursor-pointer",
                        isSelected
                          ? "border-blue-300/90 bg-white shadow-sm ring-1 ring-blue-100"
                          : "border-transparent bg-white/65 hover:border-slate-200 hover:bg-white"
                      )}
                    >
                      <div className="mb-1 flex items-center justify-between gap-1.5">
                        <span className="truncate font-mono text-[11px] font-bold text-slate-900">
                          {t.id}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          {t.isFlagged ? (
                            <AdminStatusBadge tone="warning" size="compact">
                              标记
                            </AdminStatusBadge>
                          ) : null}
                          <AdminStatusBadge tone={getTicketStatusTone(t.status)} size="compact">
                            {getTicketStatusLabel(t.status)}
                          </AdminStatusBadge>
                        </div>
                      </div>

                      <div className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-800">
                        {unread > 0 ? (
                          <AdminStatusBadge tone="danger" size="compact">
                            {unread} 未读
                          </AdminStatusBadge>
                        ) : null}
                        <span className="truncate">{t.title}</span>
                      </div>

                      <div className="mb-1.5 flex items-center gap-1 text-[11px] text-slate-500">
                        <Mail className="h-3 w-3 shrink-0 text-slate-400" />
                        <span className="truncate">{t.email}</span>
                      </div>

                      <div className="flex items-center justify-between gap-1 border-t border-slate-100 pt-1.5 text-[10px] text-slate-500">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="truncate rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
                            {typeObj?.label || t.type}
                          </span>
                          {t.priority !== "normal" ? (
                            <AdminStatusBadge tone={getTicketPriorityTone(t.priority)} size="compact">
                              {prioObj?.label || t.priority}
                            </AdminStatusBadge>
                          ) : null}
                          {group.length > 1 ? (
                            <span className="shrink-0 text-[10px] text-slate-400">{group.length}条</span>
                          ) : null}
                        </div>
                        <span className="shrink-0 font-mono text-slate-400">{t.updatedAt.slice(5, 16)}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* 中栏：会话消息气泡与固定底部回复框 */}
          <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-white">
            {currentTicket ? (
              <div onPaste={handlePasteImages} className="flex h-full min-h-0 flex-col overflow-hidden">
                {/* 会话顶栏 */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 bg-slate-50/45 px-4 py-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-sm font-bold text-slate-950">{currentTicket.id}</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(currentTicket.id, "工单编号")}
                        className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                        title="复制工单号"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <AdminStatusBadge tone={getTicketStatusTone(currentTicket.status)}>
                        {getTicketStatusLabel(currentTicket.status)}
                      </AdminStatusBadge>
                      {currentTicket.isFlagged ? (
                        <AdminStatusBadge tone="warning">已标记</AdminStatusBadge>
                      ) : null}
                      {currentTicket.priority === "urgent" || currentTicket.priority === "emergency" ? (
                        <AdminStatusBadge tone={getTicketPriorityTone(currentTicket.priority)}>
                          加急件
                        </AdminStatusBadge>
                      ) : null}
                    </div>
                    <p className="truncate text-xs text-slate-600" title={currentTicket.title}>
                      {currentTicket.title}
                    </p>
                    <div
                      className={cn(
                        "mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500",
                        showContextPanel && "xl:hidden"
                      )}
                    >
                      <span className="truncate">客户：{currentTicket.email || "未填写"}</span>
                      {currentTicket.orderNo ? (
                        <a
                          href={`/admin/orders?search=${encodeURIComponent(currentTicket.orderNo)}`}
                          className="font-mono font-medium text-indigo-600 underline underline-offset-2 hover:text-indigo-800"
                        >
                          订单：{currentTicket.orderNo}
                        </a>
                      ) : null}
                      {currentTicket.createdAt ? (
                        <span className="whitespace-nowrap">提交：{currentTicket.createdAt}</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleToggleStatus}
                      className={cn(
                        "h-8 rounded-xl text-xs font-semibold whitespace-nowrap",
                        currentTicket.status === "completed"
                          ? "border-slate-300 text-slate-700 hover:bg-slate-100"
                          : "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      )}
                    >
                      {currentTicket.status === "completed" ? "恢复处理中" : "标记已处理"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleToggleFlag}
                      className={cn(
                        "h-8 rounded-xl text-xs font-semibold whitespace-nowrap",
                        currentTicket.isFlagged
                          ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                          : "text-slate-700 hover:bg-slate-100"
                      )}
                    >
                      <Bookmark
                        className={cn(
                          "mr-1 h-3.5 w-3.5 shrink-0",
                          currentTicket.isFlagged ? "fill-amber-500 text-amber-500" : "text-slate-400"
                        )}
                      />
                      <span>{currentTicket.isFlagged ? "取消标记" : "标记工单"}</span>
                    </Button>
                  </div>
                </div>

                {/* 多工单合并会话切换条 */}
                {sources.length > 1 ? (
                  <label className="flex min-w-0 shrink-0 items-center gap-2 border-b border-slate-100 bg-blue-50/35 px-4 py-2 text-xs text-slate-600">
                    <span className="shrink-0 font-semibold text-slate-700">当前回复目标</span>
                    <select
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-400"
                      value={currentTicket.id}
                      disabled={submittingReply}
                      onChange={(event) => {
                        const source = sources.find((item) => item.id === event.target.value);
                        if (source) selectSource(source);
                      }}
                    >
                      {sources.map((source) => (
                        <option key={source.id} value={source.id}>
                          {source.channel === "live_chat" ? "在线咨询" : "工单"} · {source.id} · {source.title}{" "}
                          {source.orderNo ?? ""}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                {/* 聊天气泡消息流 */}
                <div
                  className="min-h-0 flex-1 space-y-3.5 overflow-x-hidden overflow-y-auto px-4 py-3.5 text-xs"
                  onScroll={(event) => {
                    const el = event.currentTarget;
                    followLatest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
                  }}
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-semibold">会话记录 · 按时间顺序</span>
                    <span>右键消息可回复、复制、撤回或删除</span>
                  </div>

                  {timeline.map(({ ticket: source, message: msg }, index) => {
                    const isSupport = msg.sender === "support";
                    const isRecalled = Boolean(msg.recalled);
                    const isDeletedByUser = Boolean(msg.deletedByUser);
                    const displayContent =
                      isRecalled || isDeletedByUser
                        ? (msg.originalContent ?? msg.content ?? "")
                        : (msg.content ?? "");
                    const displayImages =
                      isRecalled || isDeletedByUser ? (msg.originalImages ?? msg.images) : msg.images;
                    const displayAttachments =
                      isRecalled || isDeletedByUser
                        ? (msg.originalAttachments ?? msg.attachments)
                        : msg.attachments;
                    const hasOriginalBody = Boolean(
                      displayContent.trim() ||
                        (displayImages && displayImages.length > 0) ||
                        (displayAttachments && displayAttachments.length > 0)
                    );
                    const referencedRecalled = Boolean(
                      msg.replyTo &&
                        timeline.some(
                          (entry) =>
                            entry.message.id === msg.replyTo?.messageId && Boolean(entry.message.recalled)
                        )
                    );

                    return (
                      <div
                        key={source.id + ":" + msg.id}
                        data-admin-msg-id={msg.id}
                        data-receipt-surface="admin"
                        data-source-ticket={source.id}
                        data-receipt-message={isUnreadMessage(msg, "support") ? msg.id : undefined}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          setContextMenu({
                            x: event.clientX,
                            y: event.clientY,
                            ticketId: source.id,
                            messageId: msg.id,
                            content: displayContent,
                            sender: msg.sender,
                            senderName:
                              msg.sender === "support"
                                ? msg.senderName || "Jianlian 官方客服"
                                : msg.senderName || source.email || "客户",
                            replyExcerpt: buildMessageReplyExcerpt(msg, 120),
                            canReply: !isRecalled && !msg.id.startsWith("optimistic-"),
                            canRecall: !isRecalled,
                            canDelete: true,
                            recalled: false,
                          });
                        }}
                        className={cn("group/msg flex flex-col", isSupport ? "items-end" : "items-start")}
                      >
                        {timeline[index - 1]?.ticket.id !== source.id ? (
                          <button
                            type="button"
                            onClick={() => selectSource(source)}
                            className={cn(
                              "mb-2 max-w-full self-center break-all rounded-full border px-3 py-0.5 text-[11px] transition-colors cursor-pointer",
                              source.id === currentTicket.id
                                ? "border-blue-200 bg-blue-50/80 text-blue-800"
                                : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                            )}
                          >
                            {source.channel === "live_chat" ? "咨询" : "工单"} · {source.id} · {source.title}
                            {source.orderNo ? ` · ${source.orderNo}` : ""}
                            {source.id === currentTicket.id ? " · 当前回复" : " · 点击切换"}
                          </button>
                        ) : null}

                        <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                          <span className={cn("font-semibold", isSupport ? "text-blue-700" : "text-slate-700")}>
                            {isSupport ? "官方客服（我方）" : `客户（${msg.senderName}）`}
                          </span>
                          <span>{msg.createdAt}</span>
                          {isSupport && !isRecalled && !msg.id.startsWith("msg-ack-") ? (
                            <span className="pl-1 text-[10px] text-slate-500" title={msg.readAt}>
                              {msg.id.startsWith("optimistic-") ? "发送中" : msg.readAt ? "已读" : "未读"}
                            </span>
                          ) : null}
                          {isDeletedByUser ? (
                            <AdminStatusBadge tone="danger" size="compact">
                              客户已删除（留存原内容）
                            </AdminStatusBadge>
                          ) : isRecalled ? (
                            <AdminStatusBadge tone="warning" size="compact">
                              {msg.recalledBy === "support" ? "官方客服已撤回" : "客户已撤回（留存原内容）"}
                            </AdminStatusBadge>
                          ) : null}
                        </div>

                        <div
                          className={cn(
                            "flex max-w-full items-center gap-1.5",
                            isSupport ? "flex-row-reverse" : "flex-row"
                          )}
                        >
                          <div
                            title="右键可回复、复制、撤回或彻底删除此消息"
                            className={cn(
                              "min-w-0 max-w-[85%] overflow-hidden rounded-2xl text-xs leading-relaxed transition-all",
                              modifyingMsgId === msg.id && "opacity-60",
                              highlightedMsgId === msg.id && "ring-2 ring-blue-500 ring-offset-2 ring-offset-white",
                              isDeletedByUser
                                ? "rounded-tl-xs border border-dashed border-rose-300 bg-rose-50/55 p-3.5 text-slate-700 shadow-2xs"
                                : isRecalled
                                  ? "rounded-tl-xs border border-dashed border-amber-300 bg-amber-50/55 p-3.5 text-slate-700 shadow-2xs"
                                  : isPureImageTicketMessage({
                                        content: displayContent,
                                        images: displayImages,
                                        attachments: displayAttachments,
                                        replyTo: msg.replyTo,
                                      })
                                    ? "bg-transparent p-0 shadow-none"
                                    : isSupport
                                      ? "rounded-tr-xs bg-slate-900 p-3.5 text-white shadow-2xs"
                                      : "rounded-tl-xs border border-slate-200/90 bg-slate-50/90 p-3.5 text-slate-800 shadow-2xs"
                            )}
                          >
                            {msg.replyTo && !isRecalled ? (
                              <ChatMessageReplyBubble
                                replyTo={msg.replyTo}
                                isSelfBubble={isSupport && !isDeletedByUser}
                                isOriginalRecalled={referencedRecalled}
                                onJumpToMessage={jumpToMessage}
                              />
                            ) : null}
                            {hasOriginalBody ? (
                              <>
                                {(() => {
                                  const pureImage =
                                    !isDeletedByUser &&
                                    !isRecalled &&
                                    isPureImageTicketMessage({
                                      content: displayContent,
                                      images: displayImages,
                                      attachments: displayAttachments,
                                      replyTo: msg.replyTo,
                                    });
                                  return (
                                    <>
                                      {displayContent && !pureImage ? (
                                        <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                          {displayContent}
                                        </p>
                                      ) : null}
                                      {displayImages && displayImages.length > 0 ? (
                                        <div className={cn(pureImage ? "mt-0" : "mt-2", "flex flex-wrap gap-2")}>
                                          {displayImages.filter(isSafeAdminTicketImageSrc).map((img, i) => {
                                            const resolvedSrc = toAdminTicketMediaSrc(img);
                                            const single = displayImages.length === 1;
                                            return (
                                              <img
                                                key={i}
                                                src={resolvedSrc}
                                                alt="聊天图片"
                                                referrerPolicy="no-referrer"
                                                onClick={() => setPreviewImage(resolvedSrc)}
                                                className={cn(
                                                  "cursor-zoom-in transition hover:opacity-95",
                                                  single
                                                    ? "max-h-52 max-w-[220px] rounded-2xl border border-slate-200/90 bg-white/90 object-contain shadow-sm"
                                                    : "h-20 w-20 rounded-xl border border-slate-200/70 object-cover"
                                                )}
                                              />
                                            );
                                          })}
                                        </div>
                                      ) : null}
                                    </>
                                  );
                                })()}
                                {displayAttachments && displayAttachments.length > 0 ? (
                                  <div className="mt-2 space-y-1.5">
                                    {displayAttachments.map((att, i) => {
                                      const excel = isExcelAttachment(att);
                                      const sizeLabel = formatAttachmentSize(att.size);
                                      return (
                                        <a
                                          key={i}
                                          href={toAdminTicketMediaSrc(att.url)}
                                          download={att.name}
                                          className={cn(
                                            "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors",
                                            isSupport
                                              ? "border-white/20 bg-white/10 text-white hover:bg-white/20"
                                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                                          )}
                                        >
                                          {excel ? (
                                            <FileSpreadsheet
                                              className={cn(
                                                "h-3.5 w-3.5 shrink-0",
                                                isSupport ? "text-emerald-300" : "text-emerald-600"
                                              )}
                                            />
                                          ) : (
                                            <FileText className="h-3.5 w-3.5 shrink-0" />
                                          )}
                                          <span className="max-w-[200px] truncate">{att.name}</span>
                                          {sizeLabel ? (
                                            <span
                                              className={cn(
                                                "shrink-0 text-[10px]",
                                                isSupport ? "text-white/60" : "text-slate-400"
                                              )}
                                            >
                                              {sizeLabel}
                                            </span>
                                          ) : null}
                                          <Download className="ml-auto h-3 w-3 shrink-0 opacity-75" />
                                        </a>
                                      );
                                    })}
                                  </div>
                                ) : null}
                              </>
                            ) : (
                              <p className="italic text-slate-400">（早期撤回记录未留存原始内容）</p>
                            )}
                          </div>
                          {!isRecalled && !msg.id.startsWith("optimistic-") ? (
                            <ChatQuickReplyButton onClick={() => startReplyToMessage(msg, source.email)} />
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />

                  <ChatMessageContextMenu
                    menu={contextMenu}
                    busy={Boolean(modifyingMsgId)}
                    onClose={() => setContextMenu(null)}
                    onReply={(item) => {
                      setReplyTarget({
                        messageId: item.messageId,
                        sender: item.sender ?? "user",
                        senderName:
                          item.senderName || (item.sender === "support" ? "Jianlian 官方客服" : "客户"),
                        excerpt:
                          item.replyExcerpt || item.content.replace(/\s+/g, " ").trim().slice(0, 120) || "[消息]",
                      });
                      window.requestAnimationFrame(() => replyTextareaRef.current?.focus());
                    }}
                    onCopy={(content) => void handleCopyMessageContent(content)}
                    onRecall={(ticketId, messageId) => void handleAdminMessageModify(ticketId, messageId, "recall")}
                    onDelete={(ticketId, messageId) => void handleAdminMessageModify(ticketId, messageId, "delete")}
                  />
                </div>

                {/* 固定底部回复框（支持 Ctrl+V 粘贴截图与上传图片/文件） */}
                <form
                  onSubmit={handleAdminReply}
                  className="shrink-0 space-y-2.5 border-t border-slate-200/80 bg-slate-50/55 p-3.5"
                >
                  {replyTarget ? (
                    <ChatComposerReplyBar
                      replyTarget={replyTarget}
                      onCancel={() => setReplyTarget(null)}
                      className="mb-0"
                    />
                  ) : null}
                  <Textarea
                    ref={replyTextareaRef}
                    rows={3}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && replyTarget) {
                        e.preventDefault();
                        setReplyTarget(null);
                        return;
                      }
                      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                    placeholder="输入官方处理结果、答复方案或操作指引（支持 Ctrl+V 粘贴截图、Ctrl+Enter 快速发送，也可从右栏一键插入话术模板）…"
                    className="resize-none rounded-xl border-slate-200/90 bg-white text-xs shadow-none"
                  />

                  {replyImages.length > 0 || replyAttachments.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {replyImages.map((img, i) => (
                        <div
                          key={`img-${i}`}
                          className="group relative h-12 w-12 overflow-hidden rounded-lg border border-blue-200 bg-white"
                        >
                          <img
                            src={img}
                            alt="待发图片"
                            onClick={() => setPreviewImage(img)}
                            className="h-full w-full cursor-zoom-in object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => setReplyImages((prev) => prev.filter((_, idx) => idx !== i))}
                            className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/65 text-white hover:bg-black"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      ))}
                      {replyAttachments.map((att, i) => (
                        <div
                          key={`att-${i}`}
                          className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700"
                        >
                          {isExcelAttachment(att) ? (
                            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                          )}
                          <span className="max-w-[160px] truncate">{att.name}</span>
                          {att.size ? (
                            <span className="text-[10px] text-slate-400">{formatAttachmentSize(att.size)}</span>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => setReplyAttachments((prev) => prev.filter((_, idx) => idx !== i))}
                            className="ml-1 text-slate-400 hover:text-rose-600"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3">
                        <label
                          title="支持 PNG / JPG / WebP 图片（超大图自动压缩）及 PDF 文件（单文件 ≤ 5MB）"
                          className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-slate-600 transition-colors hover:text-blue-700"
                        >
                          <Paperclip className="h-3.5 w-3.5" />
                          <span>添加图片 / PDF</span>
                          <input
                            type="file"
                            multiple
                            accept={TICKET_ALLOWED_ATTACHMENT_ACCEPT}
                            onChange={handleAttachmentFiles}
                            className="hidden"
                          />
                        </label>
                        <ChatEmojiPickerPopover
                          allowCustomStickers
                          triggerLabel="表情包"
                          buttonTitle="插入表情、颜文字或发送收藏表情包"
                          onSelectText={insertEmojiIntoReply}
                          onSendStickerFile={handleSendStickerDirect}
                        />
                      <span className="text-[11px] text-slate-500">
                        发送回复不会自动结单；处理完成后请点击右上角<strong className="font-semibold text-emerald-700">「标记已处理」</strong>。
                      </span>
                    </div>

                    <Button
                      type="submit"
                      disabled={
                        submittingReply ||
                        (!replyText.trim() && replyImages.length === 0 && replyAttachments.length === 0)
                      }
                      size="sm"
                      className="gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {submittingReply ? "发送中..." : "发送官方答复"}
                    </Button>
                  </div>
                </form>
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center p-8">
                <AdminEmptyState
                  icon={<Headphones className="h-5 w-5" />}
                  title="请选择左侧会话开始处理"
                  description="选中工单后，中栏显示完整沟通时间线，右栏自动关联客户订单与快捷回复模板"
                  className="max-w-md border-0 bg-transparent shadow-none"
                />
              </div>
            )}
          </div>

          {/* 右栏：客户信息、关联订单快跳、历史工单统计与快捷回复模板 */}
          {currentTicket && showContextPanel ? (
            <TicketCustomerContextPanel
              currentTicket={currentTicket}
              sources={sources}
              allTickets={tickets}
              onCopy={handleCopy}
              onSelectTicket={selectSource}
              onInsertQuickReply={handleInsertQuickReply}
              className="hidden xl:flex"
            />
          ) : null}
        </div>
      </AdminListSurface>

      {/* 图片 Lightbox 预览 Modal */}
      {previewImage ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setPreviewImage(null)}
        >
          <div className="relative max-h-[90vh] max-w-[90vw] overflow-hidden rounded-2xl bg-white p-2 shadow-2xl">
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={previewImage}
              alt="大图预览"
              referrerPolicy="no-referrer"
              className="max-h-[85vh] max-w-[85vw] rounded-xl object-contain"
            />
          </div>
        </div>
      ) : null}
    </AdminPageShell>
  );
}
