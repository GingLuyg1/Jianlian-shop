"use client";

import { useTicketReceipts } from "@/hooks/use-ticket-receipts";
import { isUnreadMessage } from "@/lib/tickets/types";

import React, { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  buildGuestLoginUrl,
  clearGuestDraft,
  GUEST_DRAFT_KEYS,
  loadGuestDraft,
  saveGuestDraft,
} from "@/lib/browser/guest-draft.mjs";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Clock3,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Headphones,
  Image as ImageIcon,
  LifeBuoy,
  MessageCircle,
  MessageSquare,
  MessageSquareQuote,
  PackageCheck,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  User,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { toast } from "sonner";

import PublicLayout from "@/components/layout/PublicLayout";
import { publicMainPanelHeightClassName } from "@/components/layout/public-content";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { Button } from "@/components/ui/button";
import HoverMarqueeText from "@/components/ui/HoverMarqueeText";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator";
import ChatMessageContextMenu, { type ChatContextMenuState } from "@/components/support/ChatMessageContextMenu";
import {
  ChatComposerReplyBar,
  ChatMessageReplyBubble,
  ChatQuickReplyButton,
} from "@/components/support/ChatReplyQuote";
import { ChatEmojiPickerPopover } from "@/components/support/ChatEmojiPickerPopover";
import { cn } from "@/lib/utils";
import glass from "@/components/account/AccountGlass.module.css";
import styles from "@/components/account/AccountCenter.module.css";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import {
  detectNewSupportReplies,
  flashTabTitleForSupportReply,
  installSupportAudioUnlock,
  isSupportSoundMuted,
  playSupportReplyChime,
  seedKnownSupportMessageIds,
  setSupportSoundMuted,
  subscribeSupportSoundPref,
} from "@/lib/support/chat-notification-sound";
import { getSupabaseBrowserClient, hasSupabaseConfig } from "@/lib/supabase/client";
import {
  compressTicketImageFile,
  formatCompactBytes,
} from "@/lib/tickets/client-image-compress";
import {
  type TicketAttachment,
  type TicketType,
  type TicketPriority,
  type TicketStatus,
  type TicketMessage,
  type TicketMessageReplyQuote,
  type TicketItem,
  buildMessageReplyExcerpt,
  TICKET_TYPES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  TICKET_RETENTION_NOTICE,
  TICKET_ALLOWED_ATTACHMENT_ACCEPT,
  TICKET_MAX_FILE_BYTES,
  classifyTicketFile,
  normalizeTicketDataUrl,
  isExcelAttachment,
  isPureImageTicketMessage,
  formatAttachmentSize,
  clearLegacyLocalTickets,
} from "@/lib/tickets/types";

export default function TicketsCenterClient() {
  const searchParams = useSearchParams();
  const { isMobile } = useMobileStorefront();
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [hoveredTicketId, setHoveredTicketId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [activeTabFilter, setActiveTabFilter] = useState<"all" | "unread" | "processing" | "completed">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [contextMenu, setContextMenu] = useState<ChatContextMenuState | null>(null);
  const [modifyingMsgId, setModifyingMsgId] = useState<string | null>(null);
  const ticketsRef = useRef<TicketItem[]>([]);
  ticketsRef.current = tickets;

  const broadcastTicketsSync = useCallback((nextTickets: TicketItem[], counts?: unknown, revision?: number) => {
    try {
      window.dispatchEvent(
        new CustomEvent("jianlian-tickets-synced", {
          detail: { tickets: nextTickets, counts, revision },
        })
      );
    } catch {
      // ignore event dispatch errors
    }
  }, []);

  const handleCopyMessageContent = useCallback(async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      toast.success("已复制消息内容");
    } catch {
      toast.error("复制失败，请手动复制");
    }
  }, []);

  const handleTicketMessageModify = useCallback(async (ticketId: string, messageId: string, mode: "recall" | "delete") => {
    if (messageId.startsWith("optimistic-")) {
      toast.info("消息正在发送中，请稍候片刻再操作");
      return;
    }
    const prevSnapshot = ticketsRef.current;
    setModifyingMsgId(messageId);
    // Optimistic UI update for instant feedback
    setTickets((prev) =>
      prev.map((t) => {
        if (t.id !== ticketId) return t;
        return {
          ...t,
          messages:
            mode === "recall"
              ? t.messages.map((m) =>
                  m.id === messageId
                    ? { ...m, content: "", images: undefined, attachments: undefined, recalled: true, recalledBy: "user" as const }
                    : m
                )
              : t.messages.filter((m) => m.id !== messageId),
        };
      })
    );
    try {
      const res = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: mode === "recall" ? "recall_message" : "delete_message",
          ticketId,
          messageId,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        tickets?: TicketItem[];
        counts?: unknown;
        revision?: number;
        error?: string;
      } | null;
      if (!res.ok) {
        setTickets(prevSnapshot);
        toast.error(data?.error || (mode === "recall" ? "撤回消息失败" : "删除消息失败"));
        return;
      }
      if (data && Array.isArray(data.tickets)) {
        setTickets(data.tickets);
        broadcastTicketsSync(data.tickets, data.counts, data.revision);
      }
      toast.success(mode === "recall" ? "已撤回该条消息" : "已删除该条消息");
    } catch {
      setTickets(prevSnapshot);
      toast.error("网络异常，请稍后重试");
    } finally {
      setModifyingMsgId((curr) => (curr === messageId ? null : curr));
    }
  }, [broadcastTicketsSync]);
  const faqSliderKey = activeTabFilter === "unread" ? null : activeTabFilter;
  const {
    containerRef: faqTabsRef,
    setItemRef: setFaqTabRef,
    indicator: faqTabIndicator,
  } = useSlidingIndicator<"all" | "processing" | "completed">(faqSliderKey, [tickets.length]);

  // 新建工单表单
  const [formData, setFormData] = useState({
    type: "order" as TicketType,
    priority: "normal" as TicketPriority,
    orderNo: "",
    email: "",
    title: "",
    description: "",
    images: [] as string[],
    attachments: [] as TicketAttachment[],
  });
  const [submitting, setSubmitting] = useState(false);

  // 追加回复表单
  const [replyText, setReplyText] = useState("");
  const [replyImages, setReplyImages] = useState<string[]>([]);
  const [replyAttachments, setReplyAttachments] = useState<TicketAttachment[]>([]);
  const [replyTarget, setReplyTarget] = useState<TicketMessageReplyQuote | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const startReplyToMessage = useCallback((msg: TicketMessage) => {
    if (msg.recalled || msg.id.startsWith("optimistic-")) return;
    setReplyTarget({
      messageId: msg.id,
      sender: msg.sender,
      senderName: msg.sender === "support" ? msg.senderName || "Jianlian 官方客服" : msg.senderName || "我",
      excerpt: buildMessageReplyExcerpt(msg, 120),
    });
    window.requestAnimationFrame(() => replyTextareaRef.current?.focus());
  }, []);

  const jumpToMessage = useCallback((messageId: string) => {
    const el = document.querySelector<HTMLElement>(`[data-faq-msg-id="${CSS.escape(messageId)}"]`);
    if (!el) {
      toast.info("原消息不在当前对话中");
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
    setReplyTarget(null);
  }, [selectedTicketId]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  // 下拉与大图预览
  const [typeDropdownOpen, setTypeDropdownOpen] = useState(false);
  const [priorityDropdownOpen, setPriorityDropdownOpen] = useState(false);
  const typeDropdownRef = useRef<HTMLDivElement>(null);
  const priorityDropdownRef = useRef<HTMLDivElement>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // 下拉弹窗点空白区域或按 ESC 自动收回
  useEffect(() => {
    if (!typeDropdownOpen && !priorityDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent | PointerEvent) => {
      const target = e.target as Node | null;
      if (typeDropdownOpen && typeDropdownRef.current && !typeDropdownRef.current.contains(target)) {
        setTypeDropdownOpen(false);
      }
      if (priorityDropdownOpen && priorityDropdownRef.current && !priorityDropdownRef.current.contains(target)) {
        setPriorityDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setTypeDropdownOpen(false);
        setPriorityDropdownOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [typeDropdownOpen, priorityDropdownOpen]);

  const router = useRouter();
  const pathname = usePathname();
  // 用户登录信息
  const [userEmail, setUserEmail] = useState<string>("");
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [ticketsLoading, setTicketsLoading] = useState<boolean>(true);
  const [restoredAttachmentNotice, setRestoredAttachmentNotice] = useState<boolean>(false);
  const guestDraftRestoredRef = useRef<boolean>(false);
  const [listLoadError, setListLoadError] = useState<string>("");
  const [ticketsReadyKey, setTicketsReadyKey] = useState<number>(0);
  const [isDraggingNewTicketFiles, setIsDraggingNewTicketFiles] = useState<boolean>(false);
  const [isDraggingReplyFiles, setIsDraggingReplyFiles] = useState<boolean>(false);
  const [soundMuted, setSoundMuted] = useState<boolean>(false);
  const hasSeededSoundRef = useRef<boolean>(false);
  const lastRevisionRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSoundMuted(isSupportSoundMuted());
    const unsubscribe = subscribeSupportSoundPref(() => {
      setSoundMuted(isSupportSoundMuted());
    });
    const cleanupUnlock = installSupportAudioUnlock();
    return () => {
      unsubscribe();
      cleanupUnlock();
    };
  }, []);

  const handleToggleSound = useCallback(() => {
    const nextMuted = !soundMuted;
    setSupportSoundMuted(nextMuted);
    setSoundMuted(nextMuted);
    if (!nextMuted) {
      playSupportReplyChime({ bypassThrottle: true });
      toast.success("已开启客服回复提示音");
    } else {
      toast.info("已静音客服回复提示音");
    }
  }, [soundMuted]);

  const loadUserTickets = useCallback(async (options?: { silent?: boolean }) => {
    clearLegacyLocalTickets();
    if (!options?.silent) {
      setTicketsLoading(true);
      setListLoadError("");
    }
    try {
      const before = ticketsRef.current;
      const revQuery = options?.silent && lastRevisionRef.current ? `?sinceRev=${lastRevisionRef.current}` : "";
      const response = await fetch(`/api/tickets${revQuery}`, { cache: "no-store" });
      if (response.status === 401 || response.status === 403) {
        setIsAuthenticated(false);
        setTickets([]);
        setListLoadError("");
        return;
      }
      if (!response.ok) {
        const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
        if (!options?.silent) {
          setListLoadError(errPayload.error || `工单列表加载失败（HTTP ${response.status}）`);
        }
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as {
        unchanged?: boolean;
        revision?: number;
        tickets?: TicketItem[];
      };
      if (typeof payload.revision === "number" && Number.isFinite(payload.revision)) {
        lastRevisionRef.current = payload.revision;
      }
      if (payload.unchanged) {
        setIsAuthenticated(true);
        return;
      }
      const list = Array.isArray(payload.tickets) ? payload.tickets : [];
      if (options?.silent && before !== ticketsRef.current) return;
      if (!hasSeededSoundRef.current) {
        seedKnownSupportMessageIds(list);
        hasSeededSoundRef.current = true;
      } else {
        const freshReplies = detectNewSupportReplies(list);
        if (freshReplies.length > 0) {
          playSupportReplyChime();
          if (typeof document !== "undefined" && document.hidden) {
            flashTabTitleForSupportReply();
          }
        }
      }
      setIsAuthenticated(true);
      setTickets(list);
      setListLoadError("");
      if (list.length > 0 && !options?.silent) {
        setTicketsReadyKey((k) => k + 1);
      }
    } catch {
      if (!options?.silent) {
        setListLoadError("网络异常，暂时无法加载工单列表，请稍后重试");
      }
    } finally {
      if (!options?.silent) setTicketsLoading(false);
    }
  }, []);

  // 初始化加载服务端工单（多端实时同步）
  useEffect(() => {
    void loadUserTickets();
  }, [loadUserTickets]);

  // 支持从历史工单旧路径重定向或站内深链预填工单参数（ticket / compose / order / subject）
  const appliedQueryRef = useRef<string>("");
  useEffect(() => {
    const qs = searchParams?.toString() ?? "";
    if (!qs || appliedQueryRef.current === qs) return;
    appliedQueryRef.current = qs;

    const ticketParam = (searchParams?.get("ticket") || searchParams?.get("id") || "").trim();
    const composeParam = (searchParams?.get("compose") || "").trim();
    const orderParam = (searchParams?.get("order") || searchParams?.get("orderNo") || "").trim();
    const subjectParam = (searchParams?.get("subject") || searchParams?.get("title") || "").trim();

    if (ticketParam) {
      setSelectedTicketId(ticketParam);
      setIsCreating(false);
      return;
    }

    if (composeParam || orderParam || subjectParam) {
      setIsCreating(true);
      setSelectedTicketId(null);
      setFormData((prev) => ({
        ...prev,
        type: orderParam ? "order" : prev.type,
        orderNo: orderParam || prev.orderNo,
        title: subjectParam || prev.title,
      }));
    }
  }, [searchParams]);

  // 与右下角在线客服气泡实时联动同步
  useEffect(() => {
    const onExternalTicketsSync = (event: Event) => {
      const detail = (event as CustomEvent<{ tickets?: TicketItem[]; revision?: number }>).detail;
      if (!detail || !Array.isArray(detail.tickets)) return;
      if (typeof detail.revision === "number" && Number.isFinite(detail.revision)) {
        lastRevisionRef.current = detail.revision;
      }
      if (!hasSeededSoundRef.current) {
        seedKnownSupportMessageIds(detail.tickets);
        hasSeededSoundRef.current = true;
      } else {
        const freshReplies = detectNewSupportReplies(detail.tickets);
        if (freshReplies.length > 0) {
          playSupportReplyChime();
          if (typeof document !== "undefined" && document.hidden) {
            flashTabTitleForSupportReply();
          }
        }
      }
      setTickets(detail.tickets);
    };
    window.addEventListener("jianlian-tickets-synced", onExternalTicketsSync);
    return () => window.removeEventListener("jianlian-tickets-synced", onExternalTicketsSync);
  }, []);

  // 读取 Supabase 用户邮箱
  useEffect(() => {
    if (!hasSupabaseConfig()) return;
    let active = true;
    try {
      const supabase = getSupabaseBrowserClient();
      supabase.auth
        .getSession()
        .then(({ data }) => {
          if (!active) return;
          const rawUser = data.session?.user;
          const isRealUser = Boolean(rawUser && !isGuestAuthUser(rawUser));
          setIsAuthenticated(isRealUser);
          const email = isRealUser ? rawUser?.email : undefined;
          if (email) {
            setUserEmail(email);
            setFormData((prev) => ({ ...prev, email }));
          }
        })
        .catch(() => {});
    } catch {
      // Gracefully fall back when browser auth config is unavailable
    }
    return () => {
      active = false;
    };
  }, []);

  // 大图预览支持 Esc 关闭与背景滚动锁定
  useEffect(() => {
    if (!previewImage) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewImage(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [previewImage]);

  // 当前选中工单
  const currentTicket = useMemo(() => {
    return tickets.find((t) => t.id === selectedTicketId) || null;
  }, [tickets, selectedTicketId]);

  useTicketReceipts("faq", isCreating ? undefined : currentTicket?.id, tickets, setTickets, "mark_read");

  useEffect(() => {
    if (!selectedTicketId || isCreating || submitting) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadUserTickets({ silent: true });
    }, 20000);
    return () => window.clearInterval(timer);
  }, [selectedTicketId, isCreating, submitting, loadUserTickets]);

  // 滚动到最新消息
  useEffect(() => {
    if (currentTicket) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [currentTicket?.messages.length]);

  // 统计指标
  const stats = useMemo(() => {
    const processing = tickets.filter((t) => t.status === "processing").length;
    const completed = tickets.filter((t) => t.status === "completed").length;
    const unread = tickets.filter((t) => t.hasUnreadReply).length;
    return { processing, completed, unread };
  }, [tickets]);

  // 过滤后的工单列表
  const filteredTickets = useMemo(() => {
    return tickets.filter((ticket) => {
      if (activeTabFilter === "unread" && !ticket.hasUnreadReply) return false;
      if (activeTabFilter === "processing" && ticket.status !== "processing") return false;
      if (activeTabFilter === "completed" && ticket.status !== "completed") return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchId = ticket.id.toLowerCase().includes(q);
        const matchTitle = ticket.title.toLowerCase().includes(q);
        const matchOrder = ticket.orderNo?.toLowerCase().includes(q) ?? false;
        if (!matchId && !matchTitle && !matchOrder) return false;
      }
      return true;
    });
  }, [tickets, activeTabFilter, searchQuery]);

  // 时间格式化助手
  const getNowFormatted = () => {
    const d = new Date();
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };

  // 生成工单编号 GD-YYYYMMDD-HHMMSS-XXXX
  const generateTicketId = () => {
    const d = new Date();
    const pad = (n: number) => n.toString().padStart(2, "0");
    const dateStr = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    const timeStr = `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `GD-${dateStr}-${timeStr}-${rand}`;
  };

  // 图片粘贴处理 (Ctrl+V)
  const handlePasteImages = (
    e: React.ClipboardEvent,
    setter: React.Dispatch<React.SetStateAction<string[]>>
  ) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf("image") !== -1) {
        e.preventDefault();
        const file = items[i].getAsFile();
        if (file) {
          const classified = classifyTicketFile(file.name || "screenshot.png", file.type);
          if (!classified || classified.kind !== "image") {
            toast.error("粘贴的截图仅支持 PNG / JPG / WebP 格式");
            continue;
          }
          void compressTicketImageFile(file)
            .then((result) => {
              setter((prev) => (prev.length < 6 ? [...prev, result.dataUrl] : prev));
              toast.success(
                result.compressed
                  ? `已自动压缩并粘贴截图（${formatCompactBytes(result.originalBytes)} → ${formatCompactBytes(result.finalBytes)}）`
                  : "已通过粘贴成功添加截图"
              );
            })
            .catch((err) => {
              toast.error(err instanceof Error ? err.message : "图片压缩失败，请重试");
            });
        }
      }
    }
  };

  // 处理文件数组（供文件选择上传与拖拽上传复用）
  const processAttachmentFiles = (
    files: FileList | File[],
    onImage: (url: string) => void,
    onAttachment: (att: TicketAttachment) => void
  ) => {
    Array.from(files).forEach((file) => {
      const classified = classifyTicketFile(file.name, file.type);
      if (!classified) {
        toast.error(`不支持的附件类型：${file.name}（仅支持 PNG / JPG / WebP 图片及 PDF 文件）`);
        return;
      }
      if (classified.kind === "image") {
        void compressTicketImageFile(file)
          .then((result) => {
            onImage(result.dataUrl);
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
        onAttachment({
          name: file.name,
          url: normalizedUrl,
          mimeType: classified.mimeType,
          size: file.size,
        });
        toast.success(`已添加文件附件：${file.name}`);
      };
      reader.readAsDataURL(file);
    });
  };

  // 本地图片或 PDF 附件上传（仅支持 PNG / JPG / WebP 图片及 PDF）
  const handleAttachmentUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    onImage: (url: string) => void,
    onAttachment: (att: TicketAttachment) => void
  ) => {
    const files = e.target.files;
    if (!files) return;
    processAttachmentFiles(files, onImage, onAttachment);
    e.target.value = "";
  };

  const redirectGuestToLogin = useCallback(() => {
    saveGuestDraft(GUEST_DRAFT_KEYS.TICKET, {
      type: formData.type,
      priority: formData.priority,
      orderNo: formData.orderNo,
      email: formData.email,
      title: formData.title,
      description: formData.description,
      hadAttachments: formData.images.length > 0 || formData.attachments.length > 0,
    });
    const search = typeof window !== "undefined" ? window.location.search : "";
    toast.info("已暂存工单草稿，登录后自动恢复");
    router.push(buildGuestLoginUrl(pathname || "/tickets", search, { compose: "1" }));
  }, [formData, pathname, router]);

  // 登录后自动恢复游客暂存的工单草稿
  useEffect(() => {
    if (ticketsLoading || !isAuthenticated || guestDraftRestoredRef.current) return;
    guestDraftRestoredRef.current = true;
    const draft = loadGuestDraft<{
      type?: TicketType;
      priority?: TicketPriority;
      orderNo?: string;
      email?: string;
      title?: string;
      description?: string;
      hadAttachments?: boolean;
    }>(GUEST_DRAFT_KEYS.TICKET);
    if (!draft) return;

    setIsCreating(true);
    setSelectedTicketId(null);
    setFormData((prev) => ({
      ...prev,
      type: draft.type ?? prev.type,
      priority: draft.priority ?? prev.priority,
      orderNo: typeof draft.orderNo === "string" ? draft.orderNo : prev.orderNo,
      email: typeof draft.email === "string" && draft.email.trim() ? draft.email : prev.email,
      title: typeof draft.title === "string" ? draft.title : prev.title,
      description: typeof draft.description === "string" ? draft.description : prev.description,
    }));
    if (draft.hadAttachments) {
      setRestoredAttachmentNotice(true);
      toast.info("已恢复工单内容，请重新选择图片或附件后再提交", { duration: 6000 });
    } else {
      toast.success("已恢复登录前暂存的工单草稿");
    }
  }, [isAuthenticated, ticketsLoading]);

  // 提交新建工单（写入服务端数据库，多端实时同步）
  const handleSubmitTicket = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!isAuthenticated) {
      redirectGuestToLogin();
      return;
    }
    const trimmedDesc = formData.description.trim();
    if (!trimmedDesc || trimmedDesc.length < 6) {
      toast.error("请详细描述遇到的问题（至少6个字）");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          type: formData.type,
          priority: formData.priority,
          orderNo: formData.orderNo.trim() || undefined,
          email: formData.email.trim() || userEmail || undefined,
          title: formData.title.trim() || undefined,
          description: trimmedDesc,
          images: formData.images.length > 0 ? formData.images : undefined,
          attachments: formData.attachments.length > 0 ? formData.attachments : undefined,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        ticket?: TicketItem;
        tickets?: TicketItem[];
      };
      if (!response.ok || !payload.ticket || !Array.isArray(payload.tickets)) {
        toast.error(payload.error || "工单提交失败，请稍后重试");
        return;
      }

      setTickets(payload.tickets);
      setSelectedTicketId(payload.ticket.id);
      setIsCreating(false);
      broadcastTicketsSync(payload.tickets);
      window.dispatchEvent(new Event("jianlian-admin-badges-updated"));

      clearGuestDraft(GUEST_DRAFT_KEYS.TICKET);
      setRestoredAttachmentNotice(false);
      // 重置表单
      setFormData({
        type: "order",
        priority: "normal",
        orderNo: "",
        email: userEmail,
        title: "",
        description: "",
        images: [],
        attachments: [],
      });

      toast.success("工单提交成功！客服团队将在 24 小时内为您回复。");
    } catch {
      toast.error("网络异常，工单提交失败，请重试");
    } finally {
      setSubmitting(false);
    }
  };

  // 追加发送回复（乐观更新 + 写入服务端数据库）
  const handleSendReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentTicket || sendingReply) return;
    const text = replyText.trim();
    if (!text && replyImages.length === 0 && replyAttachments.length === 0) {
      toast.error("请输入回复内容或添加图片/文件附件");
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

    setSendingReply(true);
    setReplyText("");
    setReplyImages([]);
    setReplyAttachments([]);
    setReplyTarget(null);
    setTickets((prev) =>
      prev.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              status: "processing",
              updatedAt: nowStr,
              messages: [
                ...t.messages,
                {
                  id: optimisticId,
                  sender: "user" as const,
                  senderName: t.email || userEmail || "我",
                  content: text || (prevImages.length > 0 ? "（补充附件截图）" : "（补充文件附件）"),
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
      const response = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reply",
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
        counts?: unknown;
        revision?: number;
      };
      if (!response.ok || !Array.isArray(payload.tickets)) {
        setTickets(prevSnapshot);
        setReplyText(prevText);
        setReplyImages(prevImages);
        setReplyAttachments(prevAttachments);
        setReplyTarget(prevReplyTarget);
        toast.error(payload.error || "回复发送失败，请重试");
        return;
      }

      setTickets(payload.tickets);
      broadcastTicketsSync(payload.tickets, payload.counts, payload.revision);
      window.dispatchEvent(new Event("jianlian-admin-badges-updated"));
      toast.success("回复已发送");
    } catch {
      setTickets(prevSnapshot);
      setReplyText(prevText);
      setReplyImages(prevImages);
      setReplyAttachments(prevAttachments);
      setReplyTarget(prevReplyTarget);
      toast.error("网络异常，回复发送失败");
    } finally {
      setSendingReply(false);
    }
  };

  // 复制工单号
  const handleCopyId = (id: string) => {
    if (!navigator.clipboard?.writeText) {
      toast.error("当前环境不支持一键复制，请手动复制工单号");
      return;
    }
    navigator.clipboard
      .writeText(id)
      .then(() => {
        toast.success(`已复制工单号：${id}`);
      })
      .catch(() => {
        toast.error("复制失败，请手动复制工单号");
      });
  };

  return (
    <PublicLayout
      mobileNavigationUntilLg
      contentClassName={cn("w-full max-w-none px-4 py-3 md:px-6", isMobile && "!px-3 !pt-2 pb-6")}
    >
      <div
        data-testid="faq-glass-page"
        className={cn(
          "mx-auto flex w-full min-w-0 max-w-[1540px] flex-col gap-3.5 overflow-visible lg:min-h-0 lg:overflow-hidden",
          publicMainPanelHeightClassName,
          isMobile && "!h-auto !min-h-0 !overflow-visible"
        )}
      >
        {/* 1. 顶部工单中心 Header（与账号充值/推广中心一致的玻璃质感） */}
        <section className={cn(glass.surface, styles.panel, "relative shrink-0 overflow-hidden px-5 py-4")}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <div className={cn(glass.icon, "h-10 w-10")}>
                  <Headphones className="h-5 w-5" />
                </div>
                <h1 className="text-xl font-black tracking-tight text-slate-900 sm:text-2xl">
                  工单中心
                </h1>
                <span className="rounded-full border border-orange-200/80 bg-orange-50/90 px-2.5 py-0.5 text-xs font-bold text-orange-700 shadow-2xs">
                  专属售后服务通道
                </span>
              </div>
              <p className="text-xs font-medium text-slate-600">
                这里集中查看工单列表、客服回复和售后处理进度（客服工作时间 12:00 - 24:00 GMT+8）。工单会在{" "}
                <strong className="text-orange-600 font-bold">24 小时内回复</strong>
                ，紧急问题请联系 Telegram 在线客服加急处理。
              </p>
              {!ticketsLoading && !isAuthenticated ? (
                <div className="mt-1 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200/90 bg-amber-50/80 px-3 py-1.5 text-[11px] leading-5 text-amber-900">
                  <span>提示：提交工单需先登录正式账号，点击登录将自动暂存当前已填内容（已下单游客也可在订单查询页核验订单）。</span>
                  <button
                    type="button"
                    onClick={redirectGuestToLogin}
                    className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-0.5 text-[11px] font-bold text-white transition hover:bg-amber-700 cursor-pointer"
                  >
                    去登录
                  </button>
                </div>
              ) : null}
            </div>

            {/* 顶部可点击快捷状态筛选标签 */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
              <button
                type="button"
                onClick={() => setActiveTabFilter((prev) => (prev === "unread" ? "all" : "unread"))}
                title="点击筛选未读回复工单（再次点击恢复全部）"
                className={cn(
                  glass.inset,
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-all active:scale-95",
                  activeTabFilter === "unread"
                    ? "bg-blue-600 text-white shadow-sm shadow-blue-500/20 ring-2 ring-blue-300"
                    : "text-blue-700 hover:bg-blue-50/90 hover:border-blue-200"
                )}
              >
                <span className="flex h-2 w-2 relative">
                  {stats.unread > 0 && (
                    <span className={cn("animate-ping absolute inline-flex h-full w-full rounded-full opacity-75", activeTabFilter === "unread" ? "bg-white" : "bg-blue-400")}></span>
                  )}
                  <span className={cn("relative inline-flex rounded-full h-2 w-2", activeTabFilter === "unread" ? "bg-white" : "bg-blue-500")}></span>
                </span>
                <span>未读回复 ({stats.unread})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTabFilter((prev) => (prev === "processing" ? "all" : "processing"))}
                title="点击筛选处理中工单（再次点击恢复全部）"
                className={cn(
                  glass.inset,
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-all active:scale-95",
                  activeTabFilter === "processing"
                    ? "bg-amber-500 text-white shadow-sm shadow-amber-500/20 ring-2 ring-amber-300"
                    : "text-amber-700 hover:bg-amber-50/90 hover:border-amber-200"
                )}
              >
                <Clock className="h-3.5 w-3.5" />
                <span>处理中 ({stats.processing})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTabFilter((prev) => (prev === "completed" ? "all" : "completed"))}
                title="点击筛选已完成工单（再次点击恢复全部）"
                className={cn(
                  glass.inset,
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-all active:scale-95",
                  activeTabFilter === "completed"
                    ? "bg-emerald-600 text-white shadow-sm shadow-emerald-500/20 ring-2 ring-emerald-300"
                    : "text-emerald-700 hover:bg-emerald-50/90 hover:border-emerald-200"
                )}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>已完成 ({stats.completed})</span>
              </button>
              <button
                type="button"
                onClick={handleToggleSound}
                title={soundMuted ? "点击开启客服回复提示音" : "点击静音客服回复提示音"}
                aria-label={soundMuted ? "开启客服回复提示音" : "静音客服回复提示音"}
                aria-pressed={!soundMuted}
                className={cn(
                  glass.inset,
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all active:scale-95",
                  soundMuted
                    ? "text-slate-500 hover:bg-slate-50"
                    : "text-orange-700 hover:bg-orange-50/90 hover:border-orange-200"
                )}
              >
                {soundMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                <span>{soundMuted ? "提示音已关" : "提示音开"}</span>
              </button>
            </div>
          </div>
        </section>

        {/* 2. 主体响应式一页屏工作台 */}
        <div className="flex flex-1 min-h-0 flex-col gap-3.5 overflow-visible lg:flex-row lg:overflow-hidden">
          {/* 左栏：我的工单列表 (320px 黄金宽度，支持内部独立平滑滚动) */}
          <section className={cn(glass.surface, styles.panel, "flex w-full shrink-0 flex-col p-4 lg:h-full lg:w-[320px] lg:overflow-hidden")}>
              {/* 列表头部 */}
              <div className="mb-3 flex items-center justify-between border-b border-orange-50/80 pb-2.5 shrink-0">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">我的工单</h2>
                  <p className="text-[11px] text-muted-foreground">
                    共 {tickets.length} 条记录，{stats.unread} 条有新回复
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setIsCreating(true);
                    setSelectedTicketId(null);
                  }}
                  className={cn(
                    "gap-1 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-3 py-1 text-xs font-bold text-white shadow-sm hover:from-orange-600 hover:to-amber-600 transition-all",
                    isCreating ? "ring-2 ring-orange-300 ring-offset-1" : ""
                  )}
                >
                  <Plus className="h-3.5 w-3.5" />
                  新建工单
                </Button>
              </div>

              {/* 搜索框 */}
              <div className="relative mb-2.5 shrink-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索工单 / 订单号"
                  className="h-8.5 rounded-xl border border-slate-200/80 bg-white/95 pl-9 pr-8 text-xs shadow-none transition-all focus:border-primary focus:ring-1 focus:ring-primary/20"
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

              {/* 状态过滤 Tabs：精确 DOM 测量滑动胶囊（全部 / 处理中 / 已完成） */}
              <div
                ref={faqTabsRef}
                role="tablist"
                aria-label="工单状态筛选"
                className="relative mb-3 flex rounded-xl bg-slate-100/90 p-1 text-xs font-medium text-slate-600 shrink-0 border border-slate-200/70"
              >
                {faqTabIndicator.visible && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute top-1 bottom-1 rounded-lg bg-white shadow-xs ring-1 ring-orange-200/70",
                      faqTabIndicator.animated && "transition-all duration-300 ease-apple-out"
                    )}
                    style={{
                      left: `${faqTabIndicator.left}px`,
                      width: `${faqTabIndicator.width}px`,
                    }}
                  />
                )}
                <button
                  ref={setFaqTabRef("all")}
                  type="button"
                  role="tab"
                  aria-selected={activeTabFilter === "all"}
                  onClick={() => setActiveTabFilter("all")}
                  className={cn(
                    "relative z-10 flex-1 rounded-lg py-1.5 text-center font-bold transition-colors duration-200 text-xs cursor-pointer",
                    activeTabFilter === "all"
                      ? "text-orange-600 font-black"
                      : "hover:text-slate-900"
                  )}
                >
                  全部 {tickets.length}
                </button>
                <button
                  ref={setFaqTabRef("processing")}
                  type="button"
                  role="tab"
                  aria-selected={activeTabFilter === "processing"}
                  onClick={() => setActiveTabFilter("processing")}
                  className={cn(
                    "relative z-10 flex-1 rounded-lg py-1.5 text-center font-bold transition-colors duration-200 text-xs cursor-pointer",
                    activeTabFilter === "processing"
                      ? "text-orange-600 font-black"
                      : "hover:text-slate-900"
                  )}
                >
                  处理中 {stats.processing}
                </button>
                <button
                  ref={setFaqTabRef("completed")}
                  type="button"
                  role="tab"
                  aria-selected={activeTabFilter === "completed"}
                  onClick={() => setActiveTabFilter("completed")}
                  className={cn(
                    "relative z-10 flex-1 rounded-lg py-1.5 text-center font-bold transition-colors duration-200 text-xs cursor-pointer",
                    activeTabFilter === "completed"
                      ? "text-orange-600 font-black"
                      : "hover:text-slate-900"
                  )}
                >
                  已完成 {stats.completed}
                </button>
              </div>

              {/* 列表条目滚动区域 */}
              <div className="flex-1 space-y-2 overflow-y-auto pr-1 sidebar-scroll">
                {ticketsLoading && tickets.length === 0 ? (
                  <div
                    data-testid="faq-tickets-loading-transition"
                    className="space-y-2 py-0.5 transition-opacity duration-200"
                    role="status"
                    aria-label="正在加载工单记录"
                  >
                    {Array.from({ length: 3 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="catalog-placeholder space-y-2 rounded-2xl border border-orange-100/80 p-3"
                        style={{ animationDelay: `${idx * 70}ms` }}
                      >
                        <div className="h-3.5 w-3/4 rounded-md bg-orange-100/70" />
                        <div className="flex items-center gap-1.5">
                          <div className="h-4 w-12 rounded-md bg-orange-100/60" />
                          <div className="h-4 w-14 rounded-md bg-slate-100" />
                        </div>
                        <div className="h-3 w-full rounded-md bg-orange-50/90" />
                      </div>
                    ))}
                  </div>
                ) : listLoadError && tickets.length === 0 ? (
                  <div className="flex h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 bg-rose-50/60 p-4 text-center">
                    <AlertCircle className="h-7 w-7 text-rose-400 mb-1.5" />
                    <p className="text-xs font-semibold text-rose-700">{listLoadError}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void loadUserTickets()}
                      className="mt-3 h-7 rounded-lg border-rose-200 bg-white px-3 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      重新加载
                    </Button>
                  </div>
                ) : filteredTickets.length === 0 ? (
                  <div className="flex h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-orange-200/80 p-4 text-center">
                    <MessageSquare className="h-7 w-7 text-orange-300 mb-1.5" />
                    <p className="text-xs font-semibold text-slate-700">暂无相关工单</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      点击右上角「新建工单」即可提交售后咨询
                    </p>
                  </div>
                ) : (
                  <div key={`tickets-loaded-${ticketsReadyKey}`} className="page-turn-enter space-y-2">
                  {filteredTickets.map((ticket, ticketIndex) => {
                    const isSelected = selectedTicketId === ticket.id && !isCreating;
                    const statusObj = TICKET_STATUSES.find((s) => s.value === ticket.status);
                    const typeObj = TICKET_TYPES.find((t) => t.value === ticket.type);

                    return (
                      <div
                        key={ticket.id}
                        style={{ animationDelay: `${Math.min(ticketIndex * 36, 260)}ms` }}
                        onMouseEnter={() => setHoveredTicketId(ticket.id)}
                        onMouseLeave={() => setHoveredTicketId((curr) => (curr === ticket.id ? null : curr))}
                        onClick={() => {
                          setSelectedTicketId(ticket.id);
                          setIsCreating(false);
                        }}
                        className={cn(
                          "catalog-enter-item group relative cursor-pointer rounded-2xl border p-3 transition-all",
                          isSelected
                            ? "border-orange-400 bg-orange-50/70 shadow-xs"
                            : "border-slate-100 bg-white/70 hover:border-orange-200 hover:bg-orange-50/30"
                        )}
                      >
                        {ticket.hasUnreadReply && (
                          <span className="absolute -right-1 -top-1 flex h-2.5 w-2.5">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-blue-500" />
                          </span>
                        )}

                        <div className="mb-1 flex min-w-0 items-start justify-between gap-1.5">
                          <h3
                            className={cn(
                              "min-w-0 flex-1 text-xs font-bold leading-snug transition-colors",
                              isSelected ? "text-orange-950 font-black" : "text-slate-800 group-hover:text-orange-600"
                            )}
                          >
                            <HoverMarqueeText
                              text={ticket.title}
                              hovered={hoveredTicketId === ticket.id}
                              autoScroll={isSelected || isMobile}
                            />
                          </h3>
                        </div>

                        <div className="mb-2 flex items-center gap-1.5">
                          <span
                            className={cn(
                              "rounded-md border px-1.5 py-0.2 text-[10px] font-bold",
                              statusObj?.badgeClass
                            )}
                          >
                            {statusObj?.label}
                          </span>
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.2 text-[10px] text-slate-600">
                            {typeObj?.label}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 ml-auto truncate max-w-[110px]">
                            {ticket.updatedAt.slice(5, 16)}
                          </span>
                        </div>

                        <p className="line-clamp-2 text-[11px] leading-relaxed text-slate-500">
                          {ticket.description}
                        </p>

                        <div className="mt-2 flex items-center justify-between border-t border-slate-100/80 pt-1.5 text-[10px] font-mono text-slate-400">
                          <span>{ticket.id}</span>
                          <span className="text-slate-500">{ticket.messages.length} 条对话</span>
                        </div>
                      </div>
                    );
                  })}
                  </div>
                )}
              </div>
            </section>

            {/* 中栏与右栏组合：自适应一页屏 */}
            <div className="flex-1 min-w-0 flex flex-col lg:flex-row gap-3.5 h-full overflow-hidden">
              {/* 中栏：新建工单表单 OR 工单消息互动流 */}
              <section className={cn(glass.surface, styles.panel, "flex-1 flex flex-col p-5 h-full overflow-hidden")}>
                {isCreating ? (
                  /* 新建工单表单（简洁清爽，无多余小字） */
                  <form
                    noValidate={!isAuthenticated}
                    onSubmit={handleSubmitTicket}
                    onPaste={(e) =>
                      handlePasteImages(e, (nextOrUpdater) =>
                        setFormData((p) => ({
                          ...p,
                          images:
                            typeof nextOrUpdater === "function"
                              ? nextOrUpdater(p.images)
                              : nextOrUpdater,
                        }))
                      )
                    }
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingNewTicketFiles(true);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setIsDraggingNewTicketFiles(false);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingNewTicketFiles(false);
                      if (!e.dataTransfer?.files?.length) return;
                      processAttachmentFiles(
                        e.dataTransfer.files,
                        (url) =>
                          setFormData((p) => ({
                            ...p,
                            images: p.images.length < 6 ? [...p.images, url] : p.images,
                          })),
                        (att) =>
                          setFormData((p) => ({
                            ...p,
                            attachments: p.attachments.length < 4 ? [...p.attachments, att] : p.attachments,
                          }))
                      );
                    }}
                    className={cn(
                      "flex flex-col h-full overflow-hidden rounded-2xl transition-all",
                      isDraggingNewTicketFiles && "ring-2 ring-dashed ring-orange-400 bg-orange-50/40"
                    )}
                  >
                    <div className="flex items-center justify-between border-b border-orange-50/80 pb-3 shrink-0">
                      <div>
                        <h2 className="text-base font-black text-slate-900">新建工单</h2>
                        <p className="text-xs text-muted-foreground">客服专员将在 24 小时内核验回复，紧急情况请联系 Telegram 客服</p>
                      </div>
                    </div>
                    {!ticketsLoading && !isAuthenticated ? (
                      <div className="mt-3 flex shrink-0 items-center justify-between gap-2 rounded-xl border border-amber-200/90 bg-amber-50/85 px-3 py-2 text-xs text-amber-900">
                        <span>提交工单需先登录，当前填写内容将在点击登录或提交时自动暂存</span>
                        <button
                          type="button"
                          onClick={redirectGuestToLogin}
                          className="shrink-0 rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-amber-700 cursor-pointer"
                        >
                          去登录并保留草稿
                        </button>
                      </div>
                    ) : null}
                    {restoredAttachmentNotice ? (
                      <div className="mt-3 flex shrink-0 items-center justify-between gap-2 rounded-xl border border-sky-200/90 bg-sky-50/85 px-3 py-2 text-xs text-sky-900">
                        <span>已恢复工单内容，请重新选择图片或附件后再提交</span>
                        <button
                          type="button"
                          onClick={() => setRestoredAttachmentNotice(false)}
                          className="shrink-0 text-[11px] font-semibold text-sky-700 hover:underline cursor-pointer"
                        >
                          知道了
                        </button>
                      </div>
                    ) : null}

                    <div className="flex-1 space-y-3.5 overflow-y-auto px-1 py-3 text-xs">
                      {/* 问题类型与优先级 */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div ref={typeDropdownRef} className="space-y-1 relative">
                          <Label className="text-xs font-bold text-slate-800">问题类型</Label>
                          <div
                            onClick={() => setTypeDropdownOpen(!typeDropdownOpen)}
                            className="flex h-9 w-full cursor-pointer items-center justify-between rounded-xl border border-slate-200/90 bg-white px-3 shadow-2xs hover:border-orange-300 transition-colors"
                          >
                            <span className="font-semibold text-slate-800">
                              {TICKET_TYPES.find((t) => t.value === formData.type)?.label}
                            </span>
                            <ChevronDown className={cn("h-3.5 w-3.5 text-slate-400 transition-transform", typeDropdownOpen ? "rotate-180 text-orange-500" : "")} />
                          </div>

                          {typeDropdownOpen && (
                            <div className="absolute left-0 top-[60px] z-20 w-full rounded-2xl border border-orange-100 bg-white p-1.5 shadow-xl ring-1 ring-black/5 animate-in fade-in zoom-in-95">
                              {TICKET_TYPES.map((type) => (
                                <div
                                  key={type.value}
                                  onClick={() => {
                                    setFormData((p) => ({ ...p, type: type.value }));
                                    setTypeDropdownOpen(false);
                                  }}
                                  className={cn(
                                    "flex cursor-pointer items-center justify-between rounded-xl px-3 py-2 transition-colors",
                                    formData.type === type.value
                                      ? "bg-blue-50/90 font-bold text-blue-600"
                                      : "hover:bg-slate-50 text-slate-700"
                                  )}
                                >
                                  <div>
                                    <div className="text-xs">{type.label}</div>
                                    <div className="text-[10px] text-muted-foreground">{type.desc}</div>
                                  </div>
                                  {formData.type === type.value && <Check className="h-3.5 w-3.5 text-blue-600" />}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div ref={priorityDropdownRef} className="space-y-1 relative">
                          <Label className="text-xs font-bold text-slate-800">处理优先级</Label>
                          <div
                            onClick={() => setPriorityDropdownOpen(!priorityDropdownOpen)}
                            className="flex h-9 w-full cursor-pointer items-center justify-between rounded-xl border border-slate-200/90 bg-white px-3 shadow-2xs hover:border-orange-300 transition-colors"
                          >
                            <span className="font-semibold text-slate-800">
                              {TICKET_PRIORITIES.find((p) => p.value === formData.priority)?.label}
                            </span>
                            <ChevronDown className={cn("h-3.5 w-3.5 text-slate-400 transition-transform", priorityDropdownOpen ? "rotate-180 text-orange-500" : "")} />
                          </div>

                          {priorityDropdownOpen && (
                            <div className="absolute left-0 top-[60px] z-20 w-full rounded-2xl border border-orange-100 bg-white p-1.5 shadow-xl ring-1 ring-black/5 animate-in fade-in zoom-in-95">
                              {TICKET_PRIORITIES.map((prio) => (
                                <div
                                  key={prio.value}
                                  onClick={() => {
                                    setFormData((p) => ({ ...p, priority: prio.value }));
                                    setPriorityDropdownOpen(false);
                                  }}
                                  className={cn(
                                    "flex cursor-pointer items-center justify-between rounded-xl px-3 py-2 transition-colors",
                                    formData.priority === prio.value
                                      ? "bg-blue-50/90 font-bold text-blue-600"
                                      : "hover:bg-slate-50 text-slate-700"
                                  )}
                                >
                                  <div className="text-xs font-semibold">{prio.label}</div>
                                  {formData.priority === prio.value && <Check className="h-3.5 w-3.5 text-blue-600" />}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* 订单号与联系邮箱 */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label htmlFor="orderNo" className="text-xs font-bold text-slate-800">
                            订单号（选填）
                          </Label>
                          <Input
                            id="orderNo"
                            value={formData.orderNo}
                            onChange={(e) => setFormData((p) => ({ ...p, orderNo: e.target.value }))}
                            placeholder="如没有可不填"
                            className="h-9 rounded-xl border-slate-200/90 text-xs shadow-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="email" className="text-xs font-bold text-slate-800">
                            联系邮箱
                          </Label>
                          <Input
                            id="email"
                            type="email"
                            value={formData.email}
                            onChange={(e) => setFormData((p) => ({ ...p, email: e.target.value }))}
                            placeholder="用于接收工单处理进度答复通知"
                            className="h-9 rounded-xl border-slate-200/90 text-xs shadow-none"
                            required
                          />
                        </div>
                      </div>

                      {/* 问题描述（合并原标题与详细描述，默认和最低高度为 5 行，右下角支持拖拽调整高度） */}
                      <div className="space-y-1">
                        <Label htmlFor="description" className="text-xs font-bold text-slate-800">
                          问题描述
                        </Label>
                        <Textarea
                          id="description"
                          rows={5}
                          value={formData.description}
                          onChange={(e) => setFormData((p) => ({ ...p, description: e.target.value }))}
                          placeholder="请详细描述遇到的问题（如：订单已支付但未收到激活卡密 / USDT充值未到账、页面报错信息等）；可在当前页面直接 Ctrl+V 粘贴截图..."
                          className="min-h-[120px] resize-y rounded-xl border-slate-200/90 text-xs leading-5 shadow-none"
                          required
                        />
                      </div>

                      {/* 粘贴/上传截图或文档附件区域 */}
                      <div className="space-y-1.5">
                        <Label className="text-xs font-bold text-slate-800">图片 / PDF 附件（支持 Ctrl+V 粘贴截图，或上传 PNG / JPG / WebP / PDF）</Label>
                        <div className="flex flex-wrap items-center gap-2">
                          {formData.images.map((img, i) => (
                            <div key={i} className="group relative h-16 w-16 overflow-hidden rounded-xl border border-orange-200">
                              <img
                                src={img}
                                alt={`附件 ${i + 1}`}
                                onClick={() => setPreviewImage(img)}
                                className="h-full w-full cursor-zoom-in object-cover"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setFormData((p) => ({
                                    ...p,
                                    images: p.images.filter((_, idx) => idx !== i),
                                  }))
                                }
                                className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          ))}

                          {formData.attachments.map((att, i) => (
                            <div
                              key={`form-att-${i}`}
                              className="flex items-center gap-1.5 rounded-xl border border-orange-200/80 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700"
                            >
                              {isExcelAttachment(att) ? (
                                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                              ) : (
                                <FileText className="h-3.5 w-3.5 shrink-0 text-orange-500" />
                              )}
                              <span className="max-w-[140px] truncate">{att.name}</span>
                              {att.size ? <span className="text-[10px] text-slate-400">{formatAttachmentSize(att.size)}</span> : null}
                              <button
                                type="button"
                                onClick={() =>
                                  setFormData((p) => ({
                                    ...p,
                                    attachments: p.attachments.filter((_, idx) => idx !== i),
                                  }))
                                }
                                className="ml-0.5 text-slate-400 hover:text-rose-600"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ))}

                          {(formData.images.length < 6 || formData.attachments.length < 6) && (
                            <label className="flex h-16 w-32 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-orange-300 bg-orange-50/40 p-2 text-center transition-colors hover:bg-orange-100/50">
                              <Upload className="h-4 w-4 text-orange-500 mb-0.5" />
                              <span className="text-[10px] font-bold text-orange-700">上传图片/文件</span>
                              <span className="text-[9px] leading-tight text-center text-orange-500">支持截图粘贴 / PNG / JPG / WebP / PDF ≤5MB</span>
                              <input
                                type="file"
                                accept={TICKET_ALLOWED_ATTACHMENT_ACCEPT}
                                multiple
                                onChange={(e) =>
                                  handleAttachmentUpload(
                                    e,
                                    (url) =>
                                      setFormData((p) => ({
                                        ...p,
                                        images: p.images.length < 6 ? [...p.images, url] : p.images,
                                      })),
                                    (att) =>
                                      setFormData((p) => ({
                                        ...p,
                                        attachments: p.attachments.length < 6 ? [...p.attachments, att] : p.attachments,
                                      }))
                                  )
                                }
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2.5 border-t border-orange-50/80 pt-3 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setIsCreating(false);
                          if (tickets.length > 0) setSelectedTicketId(tickets[0].id);
                        }}
                        className="rounded-xl text-xs text-slate-600"
                      >
                        取消
                      </Button>
                      <Button
                        type="submit"
                        disabled={submitting}
                        size="sm"
                        className="gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-5 text-xs font-bold text-white shadow-sm hover:from-orange-600 hover:to-amber-600"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {submitting ? "提交中..." : "提交工单"}
                      </Button>
                    </div>
                  </form>
                ) : currentTicket ? (
                  /* 工单详情与双向客服沟通流 */
                  <div className="flex flex-col h-full overflow-hidden">
                    {/* 工单头部简报 */}
                    <div className="border-b border-orange-50/90 pb-3 shrink-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded-lg bg-orange-100/90 px-2 py-0.5 font-mono text-[11px] font-bold text-orange-800">
                            {currentTicket.id}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyId(currentTicket.id)}
                            className="text-slate-400 hover:text-slate-600"
                            title="复制工单号"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          <span
                            className={cn(
                              "rounded-md border px-2 py-0.2 text-[10px] font-bold",
                              TICKET_STATUSES.find((s) => s.value === currentTicket.status)?.badgeClass
                            )}
                          >
                            {TICKET_STATUSES.find((s) => s.value === currentTicket.status)?.label}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">
                          提交于 {currentTicket.createdAt}
                        </div>
                      </div>

                      <h2 className="mt-1.5 text-sm font-black text-slate-900 leading-snug">
                        {currentTicket.title}
                      </h2>

                      {currentTicket.orderNo && (
                        <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
                          <span className="text-slate-400">关联订单：</span>
                          <span className="font-mono font-medium text-slate-700">{currentTicket.orderNo}</span>
                        </div>
                      )}
                    </div>

                    {/* 消息对话列表 */}
                    <div className="flex-1 space-y-3 overflow-y-auto py-3 pr-1 text-xs">
                      {currentTicket.messages.map((msg) => {
                        const isUser = msg.sender === "user";
                        const isRecalled = Boolean(msg.recalled);
                        const referencedRecalled = Boolean(
                          msg.replyTo &&
                            currentTicket.messages.some(
                              (m) => m.id === msg.replyTo?.messageId && Boolean(m.recalled)
                            )
                        );
                        return (
                          <div
                            key={msg.id}
                            data-faq-msg-id={msg.id}
                            data-receipt-surface="faq"
                            data-source-ticket={currentTicket.id}
                            data-receipt-message={isUnreadMessage(msg, "user") ? msg.id : undefined}
                            onContextMenu={(event) => {
                              if (isRecalled && !isUser) return;
                              event.preventDefault();
                              setContextMenu({
                                x: event.clientX,
                                y: event.clientY,
                                ticketId: currentTicket.id,
                                messageId: msg.id,
                                content: msg.content || "",
                                sender: msg.sender,
                                senderName:
                                  msg.sender === "support"
                                    ? msg.senderName || "Jianlian 官方客服"
                                    : msg.senderName || "我",
                                replyExcerpt: buildMessageReplyExcerpt(msg, 120),
                                canReply: !isRecalled && !msg.id.startsWith("optimistic-"),
                                canRecall: isUser,
                                canDelete: isUser,
                                recalled: isRecalled,
                              });
                            }}
                            className={cn(
                              "group/msg flex flex-col",
                              isRecalled ? "items-center" : isUser ? "items-end" : "items-start"
                            )}
                          >
                            {isRecalled ? (
                              <span className="rounded-full border border-slate-200/80 bg-slate-100/80 px-3 py-1 text-[11px] text-slate-400">
                                {msg.recalledBy === "support" ? "客服撤回了一条消息" : "你撤回了一条消息"}
                              </span>
                            ) : (
                              <>
                                <div className="mb-1 flex items-center gap-1.5 text-[10px] text-slate-400">
                                  {!isUser && <span className="font-bold text-orange-700">{msg.senderName}</span>}
                                  <span>{msg.createdAt}</span>
                                  {isUser && <span className="font-bold text-slate-600">{msg.senderName}</span>}
                                  {isUser && <span className="ml-auto pl-1 text-[10px] text-slate-500" title={msg.readAt}>{msg.id.startsWith("optimistic-") ? "发送中" : msg.readAt ? "已读" : "未读"}</span>}
                                </div>

                                {/* 消息气泡 */}
                                <div
                                  className={cn(
                                    "flex max-w-full items-center gap-1.5",
                                    isUser ? "flex-row-reverse" : "flex-row"
                                  )}
                                >
                                  <div
                                    title={isUser ? "右键可回复、复制、撤回或删除此消息" : "右键可回复或复制消息内容"}
                                    className={cn(
                                      "max-w-[85%] rounded-[18px] text-xs leading-relaxed transition-all",
                                      modifyingMsgId === msg.id && "opacity-60",
                                      highlightedMsgId === msg.id && "ring-2 ring-[#df7334] ring-offset-2 ring-offset-white",
                                      isPureImageTicketMessage(msg)
                                        ? "bg-transparent p-0 shadow-none"
                                        : isUser
                                          ? "rounded-tr-xs bg-gradient-to-r from-orange-500 to-amber-500 p-3 font-medium text-white shadow-xs shadow-orange-500/10"
                                          : "rounded-tl-xs border border-orange-100/80 bg-white/95 p-3 text-slate-800 shadow-xs shadow-slate-100"
                                    )}
                                  >
                                    {msg.replyTo ? (
                                      <ChatMessageReplyBubble
                                        replyTo={msg.replyTo}
                                        isSelfBubble={isUser}
                                        isOriginalRecalled={referencedRecalled}
                                        onJumpToMessage={jumpToMessage}
                                      />
                                    ) : null}
                                    {msg.content && !isPureImageTicketMessage(msg) ? (
                                      <p className="whitespace-pre-wrap">{msg.content}</p>
                                    ) : null}

                                  {msg.images && msg.images.length > 0 && (
                                    <div className={cn(isPureImageTicketMessage(msg) ? "mt-0" : "mt-2.5", "flex flex-wrap gap-2")}>
                                      {msg.images.map((img, i) => (
                                        <img
                                          key={i}
                                          src={img}
                                          alt={`凭证截图 ${i + 1}`}
                                          onClick={() => setPreviewImage(img)}
                                          className={cn(
                                            "cursor-zoom-in transition-transform hover:scale-[1.02]",
                                            msg.images!.length === 1
                                              ? "max-h-52 max-w-[220px] rounded-2xl border border-orange-100/90 bg-white/90 object-contain shadow-sm"
                                              : "h-16 w-16 rounded-xl border border-white/60 object-cover shadow-xs"
                                          )}
                                        />
                                      ))}
                                    </div>
                                  )}

                                  {msg.attachments && msg.attachments.length > 0 && (
                                    <div className="mt-2 space-y-1.5">
                                      {msg.attachments.map((att, i) => {
                                        const excel = isExcelAttachment(att);
                                        const sizeLabel = formatAttachmentSize(att.size);
                                        return (
                                          <a
                                            key={i}
                                            href={att.url}
                                            download={att.name}
                                            className={cn(
                                              "flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors",
                                              isUser
                                                ? "border-white/30 bg-white/15 text-white hover:bg-white/25"
                                                : "border-orange-200/80 bg-orange-50/50 text-slate-700 hover:bg-orange-100/60"
                                            )}
                                          >
                                            {excel ? (
                                              <FileSpreadsheet className={cn("h-3.5 w-3.5 shrink-0", isUser ? "text-emerald-100" : "text-emerald-600")} />
                                            ) : (
                                              <FileText className={cn("h-3.5 w-3.5 shrink-0", isUser ? "text-white" : "text-orange-600")} />
                                            )}
                                            <span className="max-w-[200px] truncate">{att.name}</span>
                                            {sizeLabel && (
                                              <span className={cn("shrink-0 text-[10px]", isUser ? "text-white/75" : "text-slate-400")}>
                                                {sizeLabel}
                                              </span>
                                            )}
                                            <Download className="ml-auto h-3 w-3 shrink-0 opacity-80" />
                                          </a>
                                        );
                                      })}
                                      </div>
                                    )}
                                  </div>
                                  {!msg.id.startsWith("optimistic-") ? (
                                    <ChatQuickReplyButton onClick={() => startReplyToMessage(msg)} />
                                  ) : null}
                                </div>
                              </>
                            )}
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
                          sender: item.sender ?? "support",
                          senderName: item.senderName || (item.sender === "support" ? "Jianlian 官方客服" : "我"),
                          excerpt: item.replyExcerpt || item.content.replace(/\s+/g, " ").trim().slice(0, 120) || "[消息]",
                        });
                        window.requestAnimationFrame(() => replyTextareaRef.current?.focus());
                      }}
                      onCopy={(content) => void handleCopyMessageContent(content)}
                      onRecall={(ticketId, messageId) => void handleTicketMessageModify(ticketId, messageId, "recall")}
                      onDelete={(ticketId, messageId) => void handleTicketMessageModify(ticketId, messageId, "delete")}
                    />

                    {/* 底部追加回复输入面板 */}
                    <form
                      onSubmit={handleSendReply}
                      onPaste={(e) => handlePasteImages(e, setReplyImages)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDraggingReplyFiles(true);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          setIsDraggingReplyFiles(false);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDraggingReplyFiles(false);
                        if (!e.dataTransfer?.files?.length) return;
                        processAttachmentFiles(
                          e.dataTransfer.files,
                          (url) => setReplyImages((prev) => (prev.length < 6 ? [...prev, url] : prev)),
                          (att) => setReplyAttachments((prev) => (prev.length < 4 ? [...prev, att] : prev))
                        );
                      }}
                      className={cn(
                        "border-t border-orange-50/90 pt-2.5 shrink-0 rounded-xl transition-all",
                        isDraggingReplyFiles && "ring-2 ring-dashed ring-orange-400 bg-orange-50/40 px-2 pb-2"
                      )}
                    >
                      <div className="space-y-2">
                        {replyTarget ? (
                          <ChatComposerReplyBar
                            replyTarget={replyTarget}
                            onCancel={() => setReplyTarget(null)}
                            className="mb-0"
                          />
                        ) : null}
                        <Textarea
                          ref={replyTextareaRef}
                          rows={2}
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
                          placeholder="补充描述、反馈新情况... 可直接 Ctrl+V 粘贴截图，或左下角上传图片 / PDF"
                          className="rounded-xl border-slate-200/90 bg-white text-xs shadow-none resize-none"
                        />

                        {(replyImages.length > 0 || replyAttachments.length > 0) && (
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {replyImages.map((img, i) => (
                              <div
                                key={i}
                                className="group relative h-10 w-10 overflow-hidden rounded-lg border border-orange-200/70"
                              >
                                <img
                                  src={img}
                                  alt="回复截图"
                                  onClick={() => setPreviewImage(img)}
                                  className="h-full w-full cursor-zoom-in object-cover"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReplyImages((prev) => prev.filter((_, idx) => idx !== i))
                                  }
                                  className="absolute right-0.5 top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-black/60 text-white"
                                >
                                  <X className="h-2 w-2" />
                                </button>
                              </div>
                            ))}
                            {replyAttachments.map((att, i) => (
                              <div
                                key={`reply-att-${i}`}
                                className="flex items-center gap-1.5 rounded-lg border border-orange-200/80 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700"
                              >
                                {isExcelAttachment(att) ? (
                                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                ) : (
                                  <FileText className="h-3.5 w-3.5 shrink-0 text-orange-500" />
                                )}
                                <span className="max-w-[140px] truncate">{att.name}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReplyAttachments((prev) => prev.filter((_, idx) => idx !== i))
                                  }
                                  className="ml-0.5 text-slate-400 hover:text-rose-600"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <div className="flex items-center gap-2">
                            <label
                              title="支持 PNG / JPG / WebP 图片及 PDF 文件（单文件 ≤ 5MB）"
                              className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-slate-600 hover:text-orange-600 transition-colors"
                            >
                              <input
                                type="file"
                                accept={TICKET_ALLOWED_ATTACHMENT_ACCEPT}
                                multiple
                                onChange={(e) =>
                                  handleAttachmentUpload(
                                    e,
                                    (url) => setReplyImages((prev) => (prev.length < 6 ? [...prev, url] : prev)),
                                    (att) => setReplyAttachments((prev) => (prev.length < 6 ? [...prev, att] : prev))
                                  )
                                }
                                className="hidden"
                              />
                              <Paperclip className="h-3.5 w-3.5" />
                              <span>上传图片 / PDF</span>
                            </label>
                            <ChatEmojiPickerPopover
                              allowCustomStickers={false}
                              triggerLabel="表情"
                              buttonTitle="插入表情或颜文字"
                              onSelectText={(emoji) => {
                                setReplyText((prev) => `${prev}${emoji}`);
                                window.requestAnimationFrame(() => replyTextareaRef.current?.focus());
                              }}
                            />
                          </div>

                          <Button
                            type="submit"
                            disabled={sendingReply}
                            size="sm"
                            className="gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-4 text-xs font-bold text-white shadow-xs hover:from-orange-600 hover:to-amber-600"
                          >
                            <Send className="h-3.5 w-3.5" />
                            {sendingReply ? "发送中..." : "发送回复"}
                          </Button>
                        </div>
                      </div>
                    </form>
                  </div>
                ) : (
                  <div className={cn(glass.inset, "flex flex-1 flex-col items-center justify-center rounded-[22px] p-8 text-center")}>
                    <div className={cn(glass.icon, "mb-4 h-14 w-14 rounded-2xl")}>
                      <FileText className="h-6 w-6" />
                    </div>
                    <h3 className="text-lg font-extrabold text-slate-900">请选择一个工单</h3>
                    <p className="mt-2 max-w-[340px] text-xs leading-relaxed text-slate-500">
                      点击左侧工单后查看聊天记录、客服回复和处理进度；需要提交新问题时请点击左侧「新建工单」。
                    </p>
                    <Button
                      type="button"
                      onClick={() => setIsCreating(true)}
                      className="mt-5 h-10 gap-1.5 rounded-full bg-gradient-to-r from-[#df7334] to-[#c85f22] px-6 text-xs font-bold text-white shadow-md shadow-orange-900/15 hover:from-[#d26728] hover:to-[#b85319] lg:hidden"
                    >
                      <Plus className="h-4 w-4" />
                      新建工单
                    </Button>
                  </div>
                )}
              </section>

              {/* 右栏：提交建议与处理流程指南（紧凑舒展，彻底移除冗余FAQ） */}
              <div className="lg:w-64 flex flex-col gap-3.5 shrink-0 h-full overflow-y-auto">
                {/* 提交建议 */}
                <section className={cn(glass.surface, styles.panel, "p-4 text-left")}>
                  <div className="mb-3 flex items-center gap-2 border-b border-orange-50 pb-2">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <h3 className="text-xs font-bold text-slate-900">提交建议</h3>
                  </div>
                  <ul className="space-y-2 text-[11px] text-slate-600 leading-relaxed list-disc list-inside">
                    <li>
                      <strong className="text-slate-800">订单问题：</strong>
                      尽量填写订单号，保留支付截图与报错提示。
                    </li>
                    <li>
                      <strong className="text-slate-800">账号售后：</strong>
                      说明购买商品、登录网络环境及具体异常。以商品详情页标注的售后范围和时效为准。
                    </li>
                    <li>
                      <strong className="text-slate-800">接口问题：</strong>
                      附上请求时间、接口路径及返回报错报文。
                    </li>
                    <li className="text-amber-800 bg-amber-50/90 p-2 rounded-xl list-none mt-2 border border-amber-200/70 font-medium shadow-2xs">
                      ⚠️ 请勿提交账号密码、私钥等敏感凭据。
                    </li>
                  </ul>
                </section>

                {/* 处理流程 */}
                <section className={cn(glass.surface, styles.panel, "p-4 text-left")}>
                  <div className="flex items-center gap-2 mb-3">
                    <div className={cn(glass.icon, "h-7 w-7 rounded-lg")}>
                      <Clock3 className="h-3.5 w-3.5" />
                    </div>
                    <h3 className="text-xs font-bold text-slate-900">处理流程</h3>
                  </div>

                  <div className="relative pl-3.5 space-y-3.5 before:absolute before:bottom-1 before:left-[5px] before:top-1.5 before:w-[2px] before:bg-orange-200/70">
                    <div className="relative">
                      <div className="absolute -left-3.5 top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-orange-500 shadow-xs" />
                      <div className="text-[11px] font-bold text-slate-800">1. 提交工单</div>
                      <div className="text-[10px] text-slate-500">填写信息并上传相关凭据截图</div>
                    </div>

                    <div className="relative">
                      <div className="absolute -left-3.5 top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-amber-500 shadow-xs" />
                      <div className="text-[11px] font-bold text-slate-800">2. 客服核验</div>
                      <div className="text-[10px] text-slate-500">核对订单、余额扣费与调用日志</div>
                    </div>

                    <div className="relative">
                      <div className="absolute -left-3.5 top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500 shadow-xs" />
                      <div className="text-[11px] font-bold text-slate-800">3. 确认解决</div>
                      <div className="text-[10px] text-slate-500">客服回复后，您仍可补充问题</div>
                    </div>
                  </div>

                  <div className="mt-3.5 rounded-xl border border-orange-200/75 bg-orange-50/75 px-3 py-2.5 text-[11px] leading-relaxed text-orange-900">
                    <div className="flex items-center gap-1.5 font-bold text-orange-800">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-orange-600" />
                      <span>工单与聊天记录保留期限</span>
                    </div>
                    <p className="mt-0.5 text-[10.5px] text-orange-700/90">
                      {TICKET_RETENTION_NOTICE}
                    </p>
                  </div>
                </section>
              </div>
            </div>
          </div>

        {/* 3. 图片全屏 Lightbox 大图预览 Modal */}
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
                className="max-h-[85vh] max-w-[85vw] object-contain rounded-xl"
              />
            </div>
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
