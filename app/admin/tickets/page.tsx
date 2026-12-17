"use client";

import { useTicketReceipts } from "@/hooks/use-ticket-receipts";
import { isUnreadMessage, conversationKey, conversationMessages, groupConversations } from "@/lib/tickets/types";

import React, { FormEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Clock3,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Headphones,
  Image as ImageIcon,
  Mail,
  MessageCircle,
  MessageSquare,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Upload,
  User,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import AdminPageShell from "@/components/admin/AdminPageShell";
import { AdminListSurface, AdminTableViewport } from "@/components/admin/v2/AdminList";
import ChatMessageContextMenu, { type ChatContextMenuState } from "@/components/support/ChatMessageContextMenu";
import {
  ChatComposerReplyBar,
  ChatMessageReplyBubble,
  ChatQuickReplyButton,
} from "@/components/support/ChatReplyQuote";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

import {
  TICKET_TYPES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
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
  type TicketType,
  type TicketPriority,
} from "@/lib/tickets/types";

type AdminTicketTab = "all" | "processing" | "completed" | "flagged";

function isSafeAdminTicketImageSrc(value: string): boolean {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return false;
  return (
    /^\/api\/tickets\/media\?/i.test(trimmed) ||
    /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(trimmed) ||
    /^blob:/i.test(trimmed)
  );
}

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

async function compressAdminTicketImage(rawDataUrl: string, mimeType: string, maxEdge = 1280): Promise<string> {
  if (mimeType === "image/gif" || rawDataUrl.length <= 350 * 1024) {
    return rawDataUrl;
  }
  return await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round((img.width || 1) * scale));
      const h = Math.max(1, Math.round((img.height || 1) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const output = canvas.toDataURL("image/jpeg", 0.84);
      resolve(output.length < rawDataUrl.length ? output : rawDataUrl);
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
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

  // 回复表单状态
  const [replyText, setReplyText] = useState("");
  const [replyImages, setReplyImages] = useState<string[]>([]);
  const [replyAttachments, setReplyAttachments] = useState<TicketAttachment[]>([]);
  const [replyTarget, setReplyTarget] = useState<TicketMessageReplyQuote | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [markAsCompleted, setMarkAsCompleted] = useState(true);
  const [submittingReply, setSubmittingReply] = useState(false);
  const [contextMenu, setContextMenu] = useState<ChatContextMenuState | null>(null);
  const [modifyingMsgId, setModifyingMsgId] = useState<string | null>(null);
  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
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
    // Optimistic UI update (<16ms)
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
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const tabBarRef = useRef<HTMLDivElement>(null);
  const tabBtnRefs = useRef<Record<AdminTicketTab, HTMLButtonElement | null>>({
    all: null,
    processing: null,
    completed: null,
    flagged: null,
  });
  const [sliderStyle, setSliderStyle] = useState<{ left: number; width: number }>({ left: 4, width: 108 });
  const [leftColWidth, setLeftColWidth] = useState<number>(384);

  const updateTabGeometry = useCallback(() => {
    const bar = tabBarRef.current;
    const activeBtn = tabBtnRefs.current[activeTab];
    if (bar && activeBtn) {
      setSliderStyle({
        left: activeBtn.offsetLeft,
        width: activeBtn.offsetWidth,
      });
      setLeftColWidth(Math.max(320, Math.round(bar.getBoundingClientRect().width)));
    }
  }, [activeTab]);

  const loadingRef = useRef(false);
  const appliedParams = useRef<string | null>(null);
  const loadTicketsFromServer = useCallback(async (quiet = false) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    const before = ticketsRef.current;
    if (!quiet) setLoadingTickets(true);
    try {
      clearLegacyLocalTickets();
      const response = await fetch("/api/admin/tickets", { cache: "no-store" });
      if (!response.ok) {
        if (!quiet) toast.error("工单列表加载失败，请刷新重试");
        return;
      }
      const data = (await response.json()) as { tickets?: TicketItem[] };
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

  // 初始化从服务端数据库加载真实工单（电脑端与手机端实时同步，不再读取本地假数据）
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
    const refresh = () => { if (!document.hidden) void loadTicketsFromServer(true); };
    // Egress guard: 20s polling (was 9s); visibilitychange still refreshes immediately.
    const timer = window.setInterval(refresh, 20000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [loadTicketsFromServer, submittingReply, modifyingMsgId]);

  // 通知侧边栏和控制台刷新未处理徽章
  const syncAdminTicketsState = (newTickets: TicketItem[]) => {
    setTickets(newTickets);
    try {
      window.dispatchEvent(new Event("jianlian-admin-badges-updated"));
    } catch {}
  };

  // 当前选中工单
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

  const selectSource = (ticket: TicketItem) => {
    if (submittingReply || ticket.id === selectedTicketId) return;
    if (replyText.trim() || replyImages.length || replyAttachments.length) {
      toast.warning("请先发送或清空当前草稿，再切换回复对象");
      return;
    }
    setContextMenu(null);
    setSelectedTicketId(ticket.id);
  };

  const stats = useMemo(() => {
    const groups = Array.from(conversations.values());
    return {
      all: groups.length,
      total: groups.length,
      processing: groups.filter(group => group.some(t => t.status === "processing")).length,
      completed: groups.filter(group => group.every(t => t.status === "completed")).length,
      flagged: groups.filter(group => group.some(t => t.isFlagged)).length,
      urgent: groups.filter(group => group.some(t => t.priority !== "normal")).length,
    };
  }, [conversations]);

  useIsomorphicLayoutEffect(() => {
    updateTabGeometry();
    const bar = tabBarRef.current;
    if (!bar || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateTabGeometry);
    ro.observe(bar);
    window.addEventListener("resize", updateTabGeometry);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateTabGeometry);
    };
  }, [updateTabGeometry, stats.all, stats.processing, stats.completed, stats.flagged]);

  // 过滤工单
  const filteredTickets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return Array.from(conversations.values()).flatMap(group => {
      const pending = group.some(ticket => ticket.status === "processing");
      if ((activeTab === "completed" && pending) || (activeTab === "processing" && !pending)) return [];
      const match = group.filter(ticket => (activeTab !== "flagged" || ticket.isFlagged)
        && (!query || [ticket.id, ticket.email, ticket.title, ticket.orderNo].some(value => value?.toLowerCase().includes(query))));
      const target = match.find(ticket => ticket.status === "processing") ?? match[0];
      return target ? [target] : [];
    });
  }, [conversations, activeTab, searchQuery]);

  // 时间格式化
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
        if (file.size > 10 * 1024 * 1024) {
          toast.error("粘贴的截图不能超过 10MB");
          break;
        }
        const reader = new FileReader();
        reader.onload = async (event) => {
          const base64 = event.target?.result as string;
          if (base64) {
            const compressed = await compressAdminTicketImage(base64, file.type);
            setReplyImages((prev) => (prev.length < 6 ? [...prev, compressed] : prev));
            toast.success("已粘贴图片附件");
          }
        };
        reader.readAsDataURL(file);
        break;
      }
    }
  };

  // 上传图片或文件附件（支持 PNG/JPG/WEBP/GIF 图片及 Excel(.xlsx/.xls/.csv)、TXT、PDF 文件）
  const handleAttachmentFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    Array.from(files).forEach((file) => {
      if (file.size > TICKET_MAX_FILE_BYTES) {
        toast.error(`附件 ${file.name} 超过 5MB 限制`);
        return;
      }
      const classified = classifyTicketFile(file.name, file.type);
      if (!classified) {
        toast.error(`不支持的附件类型：${file.name}（支持图片及 Excel(.xlsx/.xls/.csv)、TXT、PDF）`);
        return;
      }
      const reader = new FileReader();
      reader.onload = async (event) => {
        const rawBase64 = event.target?.result as string;
        if (!rawBase64) return;
        const normalizedUrl = normalizeTicketDataUrl(rawBase64, classified.mimeType);
        if (classified.kind === "image") {
          const compressed = await compressAdminTicketImage(normalizedUrl, classified.mimeType);
          setReplyImages((prev) => (prev.length < 6 ? [...prev, compressed] : prev));
          toast.success(`已添加图片：${file.name}`);
        } else {
          setReplyAttachments((prev) =>
            prev.length < 6
              ? [...prev, { name: file.name, url: normalizedUrl, mimeType: classified.mimeType, size: file.size }]
              : prev
          );
          toast.success(`已添加文件附件：${file.name}`);
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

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
              status: "completed" as const,
              resolvedAt: t.resolvedAt ?? nowStr,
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
      syncAdminTicketsState(payload.tickets);
      toast.success(`已回复工单【${ticketId}】，已更新为「已处理」`);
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

  // 切换工单标记状态（用于收录进“标记”选项卡，实时同步服务端）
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

  // 快速切换结单/处理中状态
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

  const handleCopy = (val: string, label: string) => {
    navigator.clipboard?.writeText(val);
    toast.success(`已复制 ${label}`);
  };

  return (
    <AdminPageShell
      variant="v2"
      title="工单处理中心"
      description="统一处理前台用户提交的订单售后、充值异常、账号咨询与接口对接工单，12 小时内快速答复并闭环解决。"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
        {/* 顶部 Tab 切换与搜索栏（带精确 DOM 测量的丝滑滑动指示器：全部工单 · 待处理 · 已解决 · 标记） */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 pb-3">
          <div
            ref={tabBarRef}
            className="relative flex rounded-2xl bg-slate-100/90 p-1 border border-slate-200/80 shadow-2xs"
          >
            {/* 动态平滑滑动的白色高光药丸背景指示器（按实际按钮宽度精确对齐） */}
            <div
              className="pointer-events-none absolute top-1 bottom-1 rounded-xl bg-white shadow-sm ring-1 ring-slate-200/70 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
              style={{
                left: `${sliderStyle.left}px`,
                width: `${sliderStyle.width}px`,
              }}
            />

            {/* 1. 全部工单 */}
            <button
              ref={(el) => { tabBtnRefs.current.all = el; }}
              type="button"
              onClick={() => setActiveTab("all")}
              className={cn(
                "relative z-10 flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors duration-200 cursor-pointer whitespace-nowrap",
                activeTab === "all"
                  ? "text-slate-900 font-black"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <MessageSquare className="h-3.5 w-3.5 shrink-0" />
              <span>全部工单</span>
              <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-slate-200 px-1.5 text-[10px] text-slate-700 font-mono font-bold">
                {stats.all}
              </span>
            </button>

            {/* 2. 待处理（红色） */}
            <button
              ref={(el) => { tabBtnRefs.current.processing = el; }}
              type="button"
              onClick={() => setActiveTab("processing")}
              className={cn(
                "relative z-10 flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors duration-200 cursor-pointer whitespace-nowrap",
                activeTab === "processing"
                  ? "text-red-600 font-black"
                  : "text-slate-600 hover:text-red-600"
              )}
            >
              <Clock className="h-3.5 w-3.5 shrink-0 text-red-500" />
              <span>待处理</span>
              <span
                className={cn(
                  "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-mono font-bold",
                  stats.processing > 0 ? "bg-red-500 text-white" : "bg-slate-200 text-slate-600"
                )}
              >
                {stats.processing}
              </span>
            </button>

            {/* 3. 已解决（绿色） */}
            <button
              ref={(el) => { tabBtnRefs.current.completed = el; }}
              type="button"
              onClick={() => setActiveTab("completed")}
              className={cn(
                "relative z-10 flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors duration-200 cursor-pointer whitespace-nowrap",
                activeTab === "completed"
                  ? "text-emerald-600 font-black"
                  : "text-slate-600 hover:text-emerald-600"
              )}
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              <span>已处理</span>
              <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-emerald-100 text-emerald-700 px-1.5 text-[10px] font-mono font-bold">
                {stats.completed}
              </span>
            </button>

            {/* 4. 标记（黄色，始终预留数量位置并固定最小宽度，避免标记与取消标记跳动） */}
            <button
              ref={(el) => { tabBtnRefs.current.flagged = el; }}
              type="button"
              onClick={() => setActiveTab("flagged")}
              className={cn(
                "relative z-10 flex min-w-[92px] items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors duration-200 cursor-pointer whitespace-nowrap",
                activeTab === "flagged"
                  ? "text-amber-600 font-black"
                  : "text-slate-600 hover:text-amber-600"
              )}
            >
              <Bookmark className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              <span>标记</span>
              <span
                className={cn(
                  "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-mono font-bold transition-colors",
                  stats.flagged > 0 ? "bg-amber-500 text-white" : "bg-slate-200 text-slate-600"
                )}
              >
                {stats.flagged}
              </span>
            </button>
          </div>

          {/* 搜索框 */}
          <div className="relative w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索工单号 / 邮箱 / 标题"
              className="h-9 rounded-xl border-slate-200/90 pl-9 pr-8 text-xs bg-white shadow-2xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* 主体两栏客服处理工作台（左侧宽度精确对齐顶部「标记」选项卡容器右边界，剩余空间全部给右侧内容框） */}
        <AdminListSurface className="flex-1 min-h-[500px] flex flex-col p-0 overflow-hidden">
          <div
            style={{ ["--ticket-left-width" as string]: `${leftColWidth}px` }}
            className="grid grid-cols-1 lg:grid-cols-[var(--ticket-left-width)_minmax(0,1fr)] flex-1 h-full min-h-[500px]"
          >
            {/* 左侧：工单列表栏 */}
            <div className="border-r border-slate-100 flex flex-col h-full overflow-hidden bg-slate-50/40">
              <div className="p-3 border-b border-slate-100 flex items-center justify-between text-xs font-bold text-slate-700 shrink-0">
                <span>用户会话 ({filteredTickets.length})</span>
                <button
                  type="button"
                  onClick={() => void loadTicketsFromServer()}
                  disabled={loadingTickets}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                  title="刷新服务端工单列表"
                >
                  <RefreshCw className={cn("h-3 w-3", loadingTickets && "animate-spin")} />
                  <span>{loadingTickets ? "同步中..." : "刷新"}</span>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2 space-y-1">
                {loadingTickets && filteredTickets.length === 0 ? (
                  <div className="flex h-64 flex-col items-center justify-center text-center p-4">
                    <RefreshCw className="h-6 w-6 text-slate-300 mb-2 animate-spin" />
                    <p className="text-xs font-semibold text-slate-500">正在同步服务端工单...</p>
                  </div>
                ) : filteredTickets.length === 0 ? (
                  <div className="flex h-64 flex-col items-center justify-center text-center p-4">
                    <Headphones className="h-8 w-8 text-slate-300 mb-2" />
                    <p className="text-xs font-semibold text-slate-600">暂无匹配的工单</p>
                  </div>
                ) : (
                  filteredTickets.map((t) => {
                    const group = conversations.get(conversationKey(t)) ?? [t];
                    const isSelected = activeGroup === conversationKey(t);
                    const unread = group.reduce((sum, item) => sum + item.messages.filter(m => isUnreadMessage(m, "support")).length, 0);
                    const typeObj = TICKET_TYPES.find((item) => item.value === t.type);
                    const prioObj = TICKET_PRIORITIES.find((p) => p.value === t.priority);
                    const statusObj = TICKET_STATUSES.find((s) => s.value === t.status);

                    return (
                      <div
                        key={t.id}
                        onClick={() => selectSource(t)}
                        className={cn(
                          "cursor-pointer rounded-xl p-3 transition-all",
                          isSelected
                            ? "bg-white shadow-sm ring-1 ring-orange-200 border-l-4 border-l-primary"
                            : "hover:bg-white/80"
                        )}
                      >
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <span className="font-mono text-[11px] font-bold text-slate-900 truncate">
                            {t.id}
                          </span>
                          <div className="flex items-center gap-1">
                            {t.isFlagged && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.2 text-[10px] font-bold text-amber-800 border border-amber-300">
                                标记
                              </span>
                            )}
                            <span className={cn("rounded px-1.5 py-0.2 text-[10px] font-bold border", statusObj?.badgeClass)}>
                              {statusObj?.label}
                            </span>
                          </div>
                        </div>

                        <div className="text-xs font-bold text-slate-800 line-clamp-1 mb-1">
                          {unread > 0 && <span className="mr-1 rounded bg-orange-100 px-1 text-orange-800">{unread} 未读</span>}
                          {group.length > 1 && <span className="mr-1 text-slate-500">{group.length} 条工单 / 咨询</span>}
                          {t.title}
                        </div>

                        <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mb-1.5">
                          <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                          <span className="truncate">{t.email}</span>
                        </div>

                        <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-100/60">
                          <span className="rounded bg-slate-100 px-1 py-0.2 text-slate-600 font-medium">
                            {typeObj?.label}
                          </span>
                          <span className={cn("rounded px-1 py-0.2 font-semibold border", prioObj?.color)}>
                            {prioObj?.label}
                          </span>
                          <span className="font-mono">{t.updatedAt.slice(5, 16)}</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* 右侧：工单详情与客服回复工作区 */}
            <div className="min-w-0 flex flex-col h-full overflow-hidden bg-white">
              {currentTicket ? (
                <div
                  onPaste={handlePasteImages}
                  className="flex flex-col h-full overflow-hidden"
                >
                  {/* 工单头部状态栏 */}
                  <div className="p-4 border-b border-slate-100 bg-slate-50/30 flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-black text-slate-900">
                          {currentTicket.id}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(currentTicket.id, "工单编号")}
                          className="text-slate-400 hover:text-slate-600"
                          title="复制工单号"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-xs font-bold",
                            TICKET_STATUSES.find((s) => s.value === currentTicket.status)?.badgeClass
                          )}
                        >
                          {TICKET_STATUSES.find((s) => s.value === currentTicket.status)?.label}
                        </span>
                        {currentTicket.isFlagged && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800 border border-amber-300">
                            已标记
                          </span>
                        )}
                        {currentTicket.priority === "urgent" || currentTicket.priority === "emergency" ? (
                          <span className="rounded bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 border border-rose-200">
                            加急件
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        <span>客户邮箱：<strong className="text-slate-800 font-mono">{currentTicket.email}</strong></span>
                        {currentTicket.orderNo && (
                          <span>关联订单：<strong className="text-slate-800 font-mono">{currentTicket.orderNo}</strong></span>
                        )}
                        <span>提交时间：{currentTicket.createdAt}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleToggleStatus}
                        className={cn(
                          "rounded-xl text-xs font-bold transition-all whitespace-nowrap",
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
                          "w-[104px] justify-center rounded-xl text-xs font-bold transition-all",
                          currentTicket.isFlagged
                            ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                            : "text-slate-700 hover:bg-slate-100"
                        )}
                      >
                        <Bookmark className={cn("h-3.5 w-3.5 mr-1.5 shrink-0", currentTicket.isFlagged ? "fill-amber-500 text-amber-500" : "text-slate-400")} />
                        <span>{currentTicket.isFlagged ? "取消标记" : "标记工单"}</span>
                      </Button>
                    </div>
                  </div>

                  <label className="flex min-w-0 items-center gap-2 border-b px-4 py-2 text-xs text-slate-600">
                    <span className="shrink-0 font-semibold">回复至</span>
                    <select className="min-w-0 flex-1 rounded-lg border bg-white px-2 py-2" value={currentTicket.id}
                      disabled={submittingReply} onChange={event => {
                        const source = sources.find(item => item.id === event.target.value);
                        if (source) selectSource(source);
                      }}>
                      {sources.map(source => (
                        <option key={source.id} value={source.id}>
                          {source.channel === "live_chat" ? "在线咨询" : "工单"} · {source.id} · {source.title} {source.orderNo ?? ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex-1 overflow-x-hidden overflow-y-auto p-4 space-y-3.5 text-xs"
                    onScroll={event => {
                      const el = event.currentTarget;
                      followLatest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
                    }}>
                    {/* 对话沟通历史 */}
                    <div className="space-y-3 pt-2">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-400">
                        <span>会话记录 · 按时间排列</span>
                        <span className="font-normal text-slate-400">右键消息可复制、撤回或删除</span>
                      </div>
                      {timeline.map(({ ticket: source, message: msg }, index) => {
                        const isSupport = msg.sender === "support";
                        const isRecalled = Boolean(msg.recalled);
                        const isDeletedByUser = Boolean(msg.deletedByUser);
                        const displayContent = (isRecalled || isDeletedByUser)
                          ? (msg.originalContent ?? msg.content ?? "")
                          : (msg.content ?? "");
                        const displayImages = (isRecalled || isDeletedByUser)
                          ? (msg.originalImages ?? msg.images)
                          : msg.images;
                        const displayAttachments = (isRecalled || isDeletedByUser)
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
                            className={cn(
                              "group/msg flex flex-col",
                              isSupport ? "items-end" : "items-start"
                            )}
                          >
                            {timeline[index - 1]?.ticket.id !== source.id && (
                              <button type="button" onClick={() => selectSource(source)}
                                className={cn("mb-2 max-w-full self-center break-all rounded-lg border px-2 py-1 text-[11px]",
                                  source.id === currentTicket.id ? "border-orange-200 bg-orange-50 text-orange-800" : "bg-white text-slate-600")}>
                                {source.channel === "live_chat" ? "咨询" : "工单"} · {source.id} · {source.title}
                                {source.orderNo && " · " + source.orderNo}
                                {source.id === currentTicket.id ? " · 当前回复" : " · 切换回复"}
                              </button>
                            )}
                            <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                              <span className={cn("font-bold", isSupport ? "text-primary" : "text-slate-700")}>
                                {isSupport ? "官方客服（我方）" : `客户（${msg.senderName}）`}
                              </span>
                              <span>{msg.createdAt}</span>
                              {isSupport && !isRecalled && !msg.id.startsWith("msg-ack-") && (
                                <span className="ml-auto pl-1 text-[11px] text-slate-600" title={msg.readAt}>
                                  {msg.id.startsWith("optimistic-") ? "发送中" : msg.readAt ? "已读" : "未读"}
                                </span>
                              )}
                              {isDeletedByUser ? (
                                <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.2 text-[10px] font-bold text-rose-600">
                                  客户已删除（留存原内容）
                                </span>
                              ) : isRecalled ? (
                                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.2 text-[10px] font-bold text-amber-700">
                                  {msg.recalledBy === "support" ? "官方客服已撤回" : "客户已撤回（留存原内容）"}
                                </span>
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
                                  "min-w-0 max-w-[85%] overflow-hidden rounded-2xl p-3.5 text-xs leading-relaxed shadow-2xs transition-all",
                                  modifyingMsgId === msg.id && "opacity-60",
                                  highlightedMsgId === msg.id && "ring-2 ring-[#df7334] ring-offset-2 ring-offset-white",
                                  isDeletedByUser
                                    ? "border border-dashed border-rose-300 bg-rose-50/55 text-slate-700 rounded-tl-xs"
                                    : isRecalled
                                      ? "border border-dashed border-amber-300 bg-amber-50/55 text-slate-700 rounded-tl-xs"
                                      : isSupport
                                        ? "bg-slate-900 text-white rounded-tr-xs"
                                        : "border border-slate-200 bg-slate-50/90 text-slate-800 rounded-tl-xs"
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
                                  {displayContent ? (
                                    <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                      {displayContent}
                                    </p>
                                  ) : null}
                                  {displayImages && displayImages.length > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-2">
                                      {displayImages.filter(isSafeAdminTicketImageSrc).map((img, i) => (
                                        <img
                                          key={i}
                                          src={img}
                                          alt="截图"
                                          referrerPolicy="no-referrer"
                                          onClick={() => setPreviewImage(img)}
                                          className="h-14 w-14 cursor-zoom-in rounded-lg object-cover border border-white/20"
                                        />
                                      ))}
                                    </div>
                                  )}
                                  {displayAttachments && displayAttachments.length > 0 && (
                                    <div className="mt-2 space-y-1.5">
                                      {displayAttachments.map((att, i) => {
                                        const excel = isExcelAttachment(att);
                                        const sizeLabel = formatAttachmentSize(att.size);
                                        return (
                                          <a
                                        key={i}
                                        href={att.url}
                                        download={att.name}
                                        className={cn(
                                          "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors",
                                          isSupport
                                            ? "border-white/20 bg-white/10 text-white hover:bg-white/20"
                                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                                        )}
                                      >
                                        {excel ? (
                                          <FileSpreadsheet className={cn("h-3.5 w-3.5 shrink-0", isSupport ? "text-emerald-300" : "text-emerald-600")} />
                                        ) : (
                                          <FileText className="h-3.5 w-3.5 shrink-0" />
                                        )}
                                        <span className="truncate max-w-[200px]">{att.name}</span>
                                        {sizeLabel && (
                                          <span className={cn("text-[10px] shrink-0", isSupport ? "text-white/60" : "text-slate-400")}>
                                            {sizeLabel}
                                          </span>
                                        )}
                                        <Download className="ml-auto h-3 w-3 shrink-0 opacity-75" />
                                        </a>
                                      );
                                    })}
                                  </div>
                                  )}
                                </>
                              ) : (
                                <p className="italic text-slate-400">
                                  （早期撤回记录未留存原始内容）
                                </p>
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
                    </div>
                    <ChatMessageContextMenu
                      menu={contextMenu}
                      busy={Boolean(modifyingMsgId)}
                      onClose={() => setContextMenu(null)}
                      onReply={(item) => {
                        setReplyTarget({
                          messageId: item.messageId,
                          sender: item.sender ?? "user",
                          senderName: item.senderName || (item.sender === "support" ? "Jianlian 官方客服" : "客户"),
                          excerpt: item.replyExcerpt || item.content.replace(/\s+/g, " ").trim().slice(0, 120) || "[消息]",
                        });
                        window.requestAnimationFrame(() => replyTextareaRef.current?.focus());
                      }}
                      onCopy={(content) => void handleCopyMessageContent(content)}
                      onRecall={(ticketId, messageId) => void handleAdminMessageModify(ticketId, messageId, "recall")}
                      onDelete={(ticketId, messageId) => void handleAdminMessageModify(ticketId, messageId, "delete")}
                    />
                  </div>

                  {/* 官方答复输入底栏（支持 Ctrl+V 粘贴图片与上传图片/文件） */}
                  <form
                    onSubmit={handleAdminReply}
                    className="p-3.5 border-t border-slate-100 bg-slate-50/40 shrink-0 space-y-2.5"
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
                      placeholder="输入官方处理结果、答复方案或操作指引（支持直接 Ctrl+V 粘贴截图，或点击左下方添加图片/文件附件）..."
                      className="rounded-xl border-slate-200 bg-white text-xs shadow-none resize-none"
                    />

                    {(replyImages.length > 0 || replyAttachments.length > 0) && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {replyImages.map((img, i) => (
                          <div
                            key={`img-${i}`}
                            className="group relative h-12 w-12 overflow-hidden rounded-lg border border-orange-200 bg-white"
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
                              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            ) : (
                              <FileText className="h-3.5 w-3.5 text-primary shrink-0" />
                            )}
                            <span className="max-w-[160px] truncate">{att.name}</span>
                            {att.size ? <span className="text-[10px] text-slate-400">{formatAttachmentSize(att.size)}</span> : null}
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
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <label
                          title="支持 PNG/JPG/WEBP/GIF 图片及 Excel(.xlsx/.xls/.csv)、TXT、PDF 文件（单文件 ≤ 5MB）"
                          className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-slate-600 hover:text-primary transition-colors"
                        >
                          <Paperclip className="h-3.5 w-3.5" />
                          <span>添加图片/Excel/TXT/PDF</span>
                          <input
                            type="file"
                            multiple
                            accept={TICKET_ALLOWED_ATTACHMENT_ACCEPT}
                            onChange={handleAttachmentFiles}
                            className="hidden"
                          />
                        </label>
                        <span className="text-xs text-slate-500 font-medium">
                          发送回复后工单将显示为<strong className="text-emerald-700 font-bold">「已处理」</strong>；标记逻辑保持不变，客户追问会自动回到待处理。
                        </span>
                      </div>

                      <Button
                        type="submit"
                        disabled={
                          submittingReply ||
                          (!replyText.trim() && replyImages.length === 0 && replyAttachments.length === 0)
                        }
                        size="sm"
                        className="gap-1.5 rounded-xl bg-primary text-white font-bold text-xs px-5 shadow-xs hover:bg-primary/90"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {submittingReply ? "发送中..." : "发送官方答复"}
                      </Button>
                    </div>
                  </form>
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-slate-400">
                  <Headphones className="h-10 w-10 mb-2 text-slate-300" />
                  <p className="text-xs font-semibold text-slate-600">请选择左侧工单进行查看与回复</p>
                </div>
              )}
            </div>
          </div>
        </AdminListSurface>
      </div>

      {/* 图片 Lightbox 预览 Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-fade-in"
          onClick={() => setPreviewImage(null)}
        >
          <div className="relative max-h-[90vh] max-w-[90vw] overflow-hidden rounded-2xl bg-white p-2 shadow-2xl">
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={previewImage}
              alt="大图预览"
              referrerPolicy="no-referrer"
              className="max-h-[85vh] max-w-[85vw] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </AdminPageShell>
  );
}
