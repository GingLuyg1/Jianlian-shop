"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type ChangeEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ExternalLink,
  Headphones,
  ImagePlus,
  Loader2,
  LogIn,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  Plus,
  Send,
  Ticket,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { usePublicAuthProfile } from "@/components/auth/AuthProfileProvider";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { OPEN_LIVE_CHAT_EVENT } from "@/lib/support/open-public-support";
import type { TicketCounts, TicketItem } from "@/lib/tickets/types";
import { cn } from "@/lib/utils";

interface LiveChatBubbleWidgetProps {
  supportTelegramUrl: string;
  supportTelegramGroupUrl: string;
  supportTelegramChannelUrl: string;
  supportHours: string;
}

const QUICK_TOPICS = [
  { label: "订单未收到卡密", text: "你好，我刚下单支付完成，想咨询一下发货/卡密进度。" },
  { label: "商品使用咨询", text: "你好，想咨询一下商品的使用说明和注意事项。" },
  { label: "充值 / 售后协助", text: "你好，我在充值或使用过程中遇到问题，需要客服协助处理。" },
];

const MAX_CHAT_IMAGES = 3;
const MAX_IMAGE_EDGE = 1280;
const POLL_OPEN_MS = 6000;
const POLL_CLOSED_MS = 45000;
const PANEL_EXIT_MS = 220;
const LIGHTBOX_EXIT_MS = 160;

async function compressChatImageFile(file: File): Promise<string> {
  if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) {
    throw new Error("仅支持 PNG / JPG / WebP / GIF 格式图片");
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error("单张图片不能超过 10 MB");
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("图片读取失败"));
    reader.readAsDataURL(file);
  });

  if (file.type === "image/gif" || file.size <= 350 * 1024) {
    return rawDataUrl;
  }

  return await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(img.width || 1, img.height || 1));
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

function formatShortTime(ts: string | undefined): string {
  if (!ts) return "";
  const m = String(ts).match(/(\d{2}-\d{2})\s+(\d{2}:\d{2})/);
  if (m) return `${m[1]} ${m[2]}`;
  return String(ts).slice(0, 16);
}

export default function LiveChatBubbleWidget({
  supportTelegramUrl,
  supportTelegramGroupUrl,
  supportTelegramChannelUrl,
  supportHours,
}: LiveChatBubbleWidgetProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname ?? ""}?${searchParams?.toString() ?? ""}`;
  const { user: rawUser, authReady } = usePublicAuthProfile();
  const user = rawUser && !isGuestAuthUser(rawUser) ? rawUser : null;

  const [open, setOpen] = useState(false);
  const [panelRendered, setPanelRendered] = useState(false);
  const [panelClosing, setPanelClosing] = useState(false);
  const [view, setView] = useState<"chat" | "list">("chat");
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [counts, setCounts] = useState<TicketCounts>({
    processing: 0,
    completed: 0,
    flagged: 0,
    unread: 0,
    total: 0,
  });
  const [loading, setLoading] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [orderNo, setOrderNo] = useState("");
  const [showOrderInput, setShowOrderInput] = useState(false);
  const [draft, setDraft] = useState("");
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [lightboxClosing, setLightboxClosing] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const markingReadRef = useRef<Set<string>>(new Set());
  const panelExitTimerRef = useRef<number | null>(null);
  const lightboxExitTimerRef = useRef<number | null>(null);
  const prevRouteKeyRef = useRef<string>(routeKey);

  const openPanel = useCallback(() => {
    if (panelExitTimerRef.current !== null) {
      window.clearTimeout(panelExitTimerRef.current);
      panelExitTimerRef.current = null;
    }
    setPanelClosing(false);
    setPanelRendered(true);
    setOpen(true);
  }, []);

  const closePanel = useCallback(() => {
    if (!panelRendered) {
      setOpen(false);
      return;
    }
    setOpen(false);
    setPanelClosing(true);
    if (panelExitTimerRef.current !== null) {
      window.clearTimeout(panelExitTimerRef.current);
    }
    panelExitTimerRef.current = window.setTimeout(() => {
      setPanelRendered(false);
      setPanelClosing(false);
      panelExitTimerRef.current = null;
    }, PANEL_EXIT_MS);
  }, [panelRendered]);

  const togglePanel = useCallback(() => {
    if (open && !panelClosing) {
      closePanel();
    } else {
      openPanel();
    }
  }, [open, panelClosing, closePanel, openPanel]);

  const openLightbox = useCallback((src: string) => {
    if (lightboxExitTimerRef.current !== null) {
      window.clearTimeout(lightboxExitTimerRef.current);
      lightboxExitTimerRef.current = null;
    }
    setLightboxClosing(false);
    setPreviewImage(src);
  }, []);

  const closeLightbox = useCallback(() => {
    if (!previewImage) return;
    setLightboxClosing(true);
    if (lightboxExitTimerRef.current !== null) {
      window.clearTimeout(lightboxExitTimerRef.current);
    }
    lightboxExitTimerRef.current = window.setTimeout(() => {
      setPreviewImage(null);
      setLightboxClosing(false);
      lightboxExitTimerRef.current = null;
    }, LIGHTBOX_EXIT_MS);
  }, [previewImage]);

  useEffect(() => {
    return () => {
      if (panelExitTimerRef.current !== null) window.clearTimeout(panelExitTimerRef.current);
      if (lightboxExitTimerRef.current !== null) window.clearTimeout(lightboxExitTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!panelRendered && !previewImage) return;
    const onEsc = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (previewImage && !lightboxClosing) {
        closeLightbox();
      } else if (open && !panelClosing) {
        closePanel();
      }
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [panelRendered, previewImage, lightboxClosing, open, panelClosing, closeLightbox, closePanel]);

  // Smoothly auto-exit when user clicks any category, option, or area outside the chat bubble/window
  useEffect(() => {
    if (!open || panelClosing || previewImage) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      closePanel();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open, panelClosing, previewImage, closePanel]);

  // Smoothly auto-exit if route or category query param changes (e.g. Back/Forward or programmatic nav)
  useEffect(() => {
    if (prevRouteKeyRef.current === routeKey) return;
    prevRouteKeyRef.current = routeKey;
    if (open && !panelClosing) {
      closePanel();
    }
  }, [routeKey, open, panelClosing, closePanel]);

  const activeTicket = useMemo(() => {
    if (creatingNew) return null;
    if (selectedTicketId) {
      return tickets.find((t) => t.id === selectedTicketId) ?? null;
    }
    return tickets.find((t) => t.status === "processing") ?? tickets[0] ?? null;
  }, [creatingNew, selectedTicketId, tickets]);

  const fetchTickets = useCallback(
    async (silent = true) => {
      if (!user) return;
      if (!silent) setLoading(true);
      try {
        const res = await fetch("/api/tickets", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { tickets?: TicketItem[]; counts?: TicketCounts };
        const nextTickets = Array.isArray(data.tickets) ? data.tickets : [];
        setTickets(nextTickets);
        if (data.counts) setCounts(data.counts);
        setHasLoadedOnce(true);
      } catch {
        // silent network fallback on background poll
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [user]
  );

  // Listen to global open-live-chat event
  useEffect(() => {
    const onOpenLiveChat = () => {
      openPanel();
      setView("chat");
    };
    window.addEventListener(OPEN_LIVE_CHAT_EVENT, onOpenLiveChat);
    return () => window.removeEventListener(OPEN_LIVE_CHAT_EVENT, onOpenLiveChat);
  }, [openPanel]);

  // Reset user-scoped state on sign-out / account switch
  useEffect(() => {
    if (!user) {
      setTickets([]);
      setCounts({ processing: 0, completed: 0, flagged: 0, unread: 0, total: 0 });
      setSelectedTicketId(null);
      setCreatingNew(false);
      setHasLoadedOnce(false);
      return;
    }
    void fetchTickets(hasLoadedOnce);
  }, [user, fetchTickets, hasLoadedOnce]);

  // Visibility-aware polling for merchant replies (faster while open, light while closed)
  useEffect(() => {
    if (!user) return;
    if (open) {
      void fetchTickets(hasLoadedOnce);
    }
    const intervalMs = open ? POLL_OPEN_MS : POLL_CLOSED_MS;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchTickets(true);
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [user, open, fetchTickets, hasLoadedOnce]);

  // Auto mark unread reply as read when viewing that conversation
  useEffect(() => {
    if (!open || view !== "chat" || !user || !activeTicket?.hasUnreadReply) return;
    if (markingReadRef.current.has(activeTicket.id)) return;
    markingReadRef.current.add(activeTicket.id);
    void (async () => {
      try {
        const res = await fetch("/api/tickets", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "mark_read", ticketId: activeTicket.id }),
        });
        if (res.ok) {
          const data = (await res.json()) as { tickets?: TicketItem[]; counts?: TicketCounts };
          if (Array.isArray(data.tickets)) setTickets(data.tickets);
          if (data.counts) setCounts(data.counts);
        }
      } catch {
        // ignore read sync failures
      } finally {
        markingReadRef.current.delete(activeTicket.id);
      }
    })();
  }, [open, view, user, activeTicket]);

  // Scroll to newest message when opening chat or receiving messages
  const messageCount = activeTicket?.messages.length ?? 0;
  useEffect(() => {
    if (!open || view !== "chat") return;
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [open, view, activeTicket?.id, messageCount]);

  // Focus textarea when opening
  useEffect(() => {
    if (open && view === "chat" && user) {
      const id = window.setTimeout(() => composerRef.current?.focus(), 120);
      return () => window.clearTimeout(id);
    }
  }, [open, view, user, activeTicket?.id, creatingNew]);

  const appendImageFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    const slots = Math.max(0, MAX_CHAT_IMAGES - pendingImages.length);
    if (slots === 0) {
      toast.error(`单次最多发送 ${MAX_CHAT_IMAGES} 张截图`);
      return;
    }
    const next: string[] = [];
    for (const file of list.slice(0, slots)) {
      try {
        const compressed = await compressChatImageFile(file);
        next.push(compressed);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "图片处理失败");
      }
    }
    if (next.length > 0) {
      setPendingImages((prev) => [...prev, ...next].slice(0, MAX_CHAT_IMAGES));
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) {
      void appendImageFiles(event.target.files);
    }
    event.target.value = "";
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = event.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item && item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) imageFiles.push(f);
      }
    }
    if (imageFiles.length > 0) {
      event.preventDefault();
      void appendImageFiles(imageFiles);
    }
  };

  const handleSend = async (overrideText?: string) => {
    if (!user || sending) return;
    const text = (overrideText ?? draft).trim();
    const imagesToSend = overrideText ? [] : pendingImages;
    if (!text && imagesToSend.length === 0) return;

    setSending(true);
    try {
      const isReplyingExisting = Boolean(activeTicket && !creatingNew);
      const payload = isReplyingExisting
        ? {
            action: "reply",
            ticketId: activeTicket!.id,
            content: text,
            images: imagesToSend.length > 0 ? imagesToSend : undefined,
          }
        : {
            action: "create",
            channel: "live_chat",
            type: orderNo.trim() ? "order" : "other",
            priority: "normal",
            orderNo: orderNo.trim() || undefined,
            description: text,
            images: imagesToSend.length > 0 ? imagesToSend : undefined,
          };

      const res = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        error?: string;
        ticket?: TicketItem;
        tickets?: TicketItem[];
        counts?: TicketCounts;
      };
      if (!res.ok) {
        toast.error(data.error || "消息发送失败，请稍后重试");
        return;
      }

      if (Array.isArray(data.tickets)) setTickets(data.tickets);
      if (data.counts) setCounts(data.counts);
      if (data.ticket?.id) {
        setSelectedTicketId(data.ticket.id);
        setCreatingNew(false);
      }
      if (!overrideText) {
        setDraft("");
        setPendingImages([]);
      }
      setOrderNo("");
      setShowOrderInput(false);
    } catch {
      toast.error("网络异常，消息发送失败，请稍后重试");
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void handleSend();
    }
  };

  const loginHref = pathname && pathname !== "/login" ? `/login?redirect=${encodeURIComponent(pathname)}` : "/login";

  return (
    <>
      {/* Floating Launcher Bubble + Expanded Liquid-Glass Chat Window */}
      <div
        ref={rootRef}
        data-testid="live-chat-bubble-root"
        className="fixed bottom-5 right-4 z-[60] flex flex-col items-end gap-3 md:bottom-8 md:right-5"
      >
        {panelRendered ? (
          <section
            aria-label="Jianlian 在线客服对话窗"
            data-testid="live-chat-window"
            data-state={panelClosing ? "closing" : "open"}
            className={cn(
              "flex h-[min(590px,calc(100dvh-110px))] w-[calc(100vw-24px)] max-w-[392px] flex-col overflow-hidden rounded-[24px] border border-orange-200/80 bg-white/95 shadow-[0_24px_64px_-16px_rgba(124,62,22,0.28),0_4px_18px_-4px_rgba(15,23,42,0.08)] backdrop-blur-xl",
              panelClosing ? "live-chat-panel-exit" : "live-chat-panel-enter"
            )}
          >
            {/* Header */}
            <header className="flex shrink-0 items-center justify-between gap-2 bg-gradient-to-r from-[#eb6f24] via-[#e2611b] to-[#d25112] px-4 py-3 text-white">
              <div className="flex min-w-0 items-center gap-2.5">
                {user && view === "list" ? (
                  <button
                    type="button"
                    onClick={() => setView("chat")}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/15 transition-colors hover:bg-white/25"
                    aria-label="返回当前对话"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                ) : (
                  <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-white/18 ring-1 ring-white/25">
                    <Headphones className="h-4.5 w-4.5 text-white" />
                    <span
                      aria-hidden="true"
                      className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#e2611b]"
                    />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[14px] font-bold leading-tight">
                    <span className="truncate">
                      {view === "list" ? "历史对话记录" : "Jianlian 在线客服"}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-orange-50/90">
                    {user ? "消息实时同步至工单与客服端" : `服务时间 ${supportHours}`}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {user ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setView((prev) => (prev === "list" ? "chat" : "list"))}
                      title="切换历史会话"
                      className={cn(
                        "relative flex h-8 items-center gap-1 rounded-xl px-2 text-[11.5px] font-semibold transition-colors",
                        view === "list" ? "bg-white text-[#d25112]" : "bg-white/15 text-white hover:bg-white/25"
                      )}
                    >
                      <MessagesSquare className="h-3.5 w-3.5" />
                      <span>会话</span>
                      {counts.unread > 0 ? (
                        <span className="ml-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                          {counts.unread > 9 ? "9+" : counts.unread}
                        </span>
                      ) : null}
                    </button>
                    <Link
                      href="/faq"
                      onClick={closePanel}
                      title="前往完整工单中心"
                      className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/15 text-white transition-colors hover:bg-white/25"
                    >
                      <Ticket className="h-3.5 w-3.5" />
                    </Link>
                  </>
                ) : null}
                <button
                  type="button"
                  onClick={closePanel}
                  aria-label="关闭客服窗口"
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/15 text-white transition-colors hover:bg-white/25"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </header>

            {/* Body */}
            {!authReady ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                <span>正在连接在线客服…</span>
              </div>
            ) : !user ? (
              /* Guest / Unauthenticated View */
              <div className="live-chat-view-enter flex flex-1 flex-col justify-between overflow-y-auto bg-gradient-to-b from-[#fffaf5] to-white p-4">
                <div className="space-y-3.5">
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-100 text-primary">
                      <Headphones className="h-3.5 w-3.5" />
                    </div>
                    <div className="rounded-2xl rounded-tl-sm border border-orange-100/90 bg-white px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-700 shadow-xs">
                      您好！登录后即可在此窗口<strong>直接与客服实时聊天并发送截图</strong>，对话会自动同步到您的工单记录，客服回复后右下角气泡会实时提醒。
                    </div>
                  </div>

                  <div className="rounded-2xl border border-orange-200/80 bg-gradient-to-br from-orange-50/85 to-white p-4 shadow-xs">
                    <div className="text-[13.5px] font-bold text-slate-900">登录后开启站内实时会话</div>
                    <p className="mt-1 text-xs leading-5 text-slate-600">
                      支持文字、粘贴截图、自动关联订单号，并随时在工单中心回看完整沟通记录。
                    </p>
                    <Link
                      href={loginHref}
                      onClick={closePanel}
                      className="mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#eb6f24] to-[#d85814] text-[13px] font-bold text-white shadow-sm shadow-orange-200 transition hover:brightness-105"
                    >
                      <LogIn className="h-4 w-4" />
                      <span>登录 / 注册后开始聊天</span>
                    </Link>
                  </div>

                  <div className="space-y-2">
                    <div className="px-1 text-[11.5px] font-semibold text-slate-500">
                      未登录也可直接通过 Telegram 联系或加群
                    </div>
                    <div className="grid gap-2">
                      <a
                        href={supportTelegramUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 text-xs transition hover:border-orange-200 hover:bg-orange-50/40"
                      >
                        <span className="flex items-center gap-2 font-semibold text-slate-800">
                          <Send className="h-3.5 w-3.5 text-primary" />
                          <span>Telegram 一对一客服</span>
                        </span>
                        <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                      </a>
                      <a
                        href={supportTelegramGroupUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 text-xs transition hover:border-orange-200 hover:bg-orange-50/40"
                      >
                        <span className="flex items-center gap-2 font-semibold text-slate-800">
                          <Users className="h-3.5 w-3.5 text-primary" />
                          <span>Telegram 官方交流群组</span>
                        </span>
                        <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                      </a>
                      <a
                        href={supportTelegramChannelUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 text-xs transition hover:border-orange-200 hover:bg-orange-50/40"
                      >
                        <span className="flex items-center gap-2 font-semibold text-slate-800">
                          <Megaphone className="h-3.5 w-3.5 text-primary" />
                          <span>Telegram 官方通知频道</span>
                        </span>
                        <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            ) : view === "list" ? (
              /* Logged-in Conversation List View */
              <div key="view-list" className="live-chat-view-enter flex flex-1 flex-col overflow-hidden bg-[#fffcf8]">
                <div className="flex shrink-0 items-center justify-between border-b border-orange-100/80 px-3.5 py-2.5">
                  <span className="text-xs font-medium text-slate-500">共 {tickets.length} 条会话（同步工单中心）</span>
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingNew(true);
                      setSelectedTicketId(null);
                      setView("chat");
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-xs font-semibold text-white transition hover:brightness-105"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>新对话</span>
                  </button>
                </div>
                <div className="flex-1 space-y-2 overflow-y-auto p-3">
                  {loading && tickets.length === 0 ? (
                    <div className="flex h-36 items-center justify-center gap-2 text-xs text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      <span>加载会话中…</span>
                    </div>
                  ) : tickets.length === 0 ? (
                    <div className="flex h-44 flex-col items-center justify-center gap-2 text-center text-xs text-slate-500">
                      <MessageCircle className="h-7 w-7 text-orange-300" />
                      <span>暂无历史对话，点击上方「新对话」立即发起咨询</span>
                    </div>
                  ) : (
                    tickets.map((ticket) => {
                      const lastMsg = ticket.messages[ticket.messages.length - 1];
                      const selected = activeTicket?.id === ticket.id && !creatingNew;
                      return (
                        <button
                          key={ticket.id}
                          type="button"
                          onClick={() => {
                            setCreatingNew(false);
                            setSelectedTicketId(ticket.id);
                            setView("chat");
                          }}
                          className={cn(
                            "w-full rounded-xl border p-3 text-left transition",
                            selected
                              ? "border-orange-300 bg-orange-50/70 shadow-2xs"
                              : "border-slate-200/80 bg-white hover:border-orange-200 hover:bg-orange-50/30"
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-bold text-slate-900">
                              {ticket.hasUnreadReply ? (
                                <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500" />
                              ) : null}
                              <span className="truncate">{ticket.title}</span>
                            </span>
                            <span
                              className={cn(
                                "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                ticket.status === "completed"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-amber-50 text-amber-700"
                              )}
                            >
                              {ticket.status === "completed" ? "已回复" : "处理中"}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-1 text-xs text-slate-500">
                            {lastMsg?.content || ticket.description}
                          </p>
                          <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-slate-400">
                            <span className="font-mono">{ticket.id}</span>
                            <span>{formatShortTime(ticket.updatedAt || ticket.createdAt)}</span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              /* Logged-in Active Chat View */
              <>
                {/* Sub-bar for active ticket context */}
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-orange-100/80 bg-[#fffaf4] px-3.5 py-2 text-[11.5px]">
                  {activeTicket && !creatingNew ? (
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                          activeTicket.status === "completed"
                            ? "bg-emerald-100/80 text-emerald-800"
                            : "bg-amber-100/80 text-amber-800"
                        )}
                      >
                        {activeTicket.status === "completed" ? "已回复" : "处理中"}
                      </span>
                      <span className="truncate font-mono text-[11px] text-slate-600">{activeTicket.id}</span>
                      {activeTicket.orderNo ? (
                        <span className="hidden truncate rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-500 ring-1 ring-slate-200/80 sm:inline">
                          {activeTicket.orderNo}
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <span className="font-semibold text-slate-700">发起新对话</span>
                  )}
                  <div className="flex shrink-0 items-center gap-2">
                    {activeTicket && !creatingNew ? (
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingNew(true);
                          setSelectedTicketId(null);
                        }}
                        className="inline-flex items-center gap-0.5 font-semibold text-primary hover:underline"
                      >
                        <Plus className="h-3 w-3" />
                        <span>新对话</span>
                      </button>
                    ) : tickets.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setCreatingNew(false)}
                        className="font-semibold text-primary hover:underline"
                      >
                        返回最近会话
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Messages Stream */}
                <div
                  key={`view-chat-${creatingNew ? "new" : activeTicket?.id ?? "empty"}`}
                  className="live-chat-view-enter flex-1 space-y-3 overflow-y-auto bg-gradient-to-b from-[#fffdfa] to-[#fff8f1]/50 px-3.5 py-3"
                >
                  {loading && !hasLoadedOnce ? (
                    <div className="flex h-36 items-center justify-center gap-2 text-xs text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      <span>正在同步对话记录…</span>
                    </div>
                  ) : activeTicket && !creatingNew ? (
                    activeTicket.messages.map((msg) => {
                      const isSupport = msg.sender === "support";
                      return (
                        <div
                          key={msg.id}
                          className={cn("live-chat-msg-enter flex flex-col gap-1", isSupport ? "items-start" : "items-end")}
                        >
                          <div className="flex items-center gap-1.5 px-1 text-[10.5px] text-slate-400">
                            <span>{isSupport ? msg.senderName || "Jianlian 官方客服" : "我"}</span>
                            <span>·</span>
                            <span>{formatShortTime(msg.createdAt)}</span>
                          </div>
                          <div
                            className={cn(
                              "max-w-[84%] break-words rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed shadow-2xs",
                              isSupport
                                ? "rounded-tl-sm border border-orange-100/90 bg-white text-slate-800"
                                : "rounded-tr-sm bg-gradient-to-br from-[#eb6f24] to-[#d85814] text-white"
                            )}
                          >
                            {msg.content ? <p className="whitespace-pre-wrap">{msg.content}</p> : null}
                            {msg.images && msg.images.length > 0 ? (
                              <div className="mt-2 grid grid-cols-2 gap-1.5">
                                {msg.images.map((imgUrl, idx) => (
                                  <button
                                    key={`${msg.id}-img-${idx}`}
                                    type="button"
                                    onClick={() => openLightbox(imgUrl)}
                                    className="overflow-hidden rounded-lg border border-black/10 bg-white/80 transition duration-200 hover:scale-[1.02] hover:opacity-95"
                                  >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={imgUrl}
                                      alt="聊天截图附件"
                                      className="h-24 w-full object-cover"
                                    />
                                  </button>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    /* Fresh Welcome Conversation */
                    <div className="space-y-3">
                      <div className="flex items-start gap-2">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-100 text-primary">
                          <Headphones className="h-3.5 w-3.5" />
                        </div>
                        <div className="rounded-2xl rounded-tl-sm border border-orange-100/90 bg-white px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-700 shadow-2xs">
                          您好！请直接发送您遇到的问题或粘贴截图，消息会同步推送至客服端与您的工单中心，收到后会第一时间在这里回复您。
                        </div>
                      </div>

                      <div className="space-y-1.5 pl-9">
                        <div className="text-[11px] font-medium text-slate-400">快捷咨询：</div>
                        <div className="flex flex-wrap gap-1.5">
                          {QUICK_TOPICS.map((item) => (
                            <button
                              key={item.label}
                              type="button"
                              onClick={() => setDraft(item.text)}
                              className="rounded-full border border-orange-200/80 bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 transition hover:border-primary hover:bg-orange-50 hover:text-primary"
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Composer */}
                <div className="shrink-0 border-t border-orange-100/90 bg-white p-2.5">
                  {/* Optional order number binder for new conversation */}
                  {(!activeTicket || creatingNew) && showOrderInput ? (
                    <div className="mb-2 flex items-center gap-1.5">
                      <input
                        type="text"
                        value={orderNo}
                        onChange={(e) => setOrderNo(e.target.value)}
                        placeholder="选填订单号（如 JL2026...）"
                        className="h-8 flex-1 rounded-lg border border-orange-200/80 bg-orange-50/30 px-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-primary focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setOrderNo("");
                          setShowOrderInput(false);
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                        aria-label="收起订单号输入"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : null}

                  {/* Pending image thumbnails */}
                  {pendingImages.length > 0 ? (
                    <div className="mb-2 flex flex-wrap gap-2">
                      {pendingImages.map((src, idx) => (
                        <div
                          key={`pending-${idx}`}
                          className="relative h-14 w-14 overflow-hidden rounded-lg border border-orange-200 bg-orange-50/40"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={src} alt="待发送截图" className="h-full w-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setPendingImages((prev) => prev.filter((_, i) => i !== idx))}
                            aria-label="移除截图"
                            className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/65 text-white hover:bg-black"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div className="flex items-end gap-1.5 rounded-2xl border border-orange-200/80 bg-[#fffcf8] px-2 py-1.5 focus-within:border-primary/80 focus-within:ring-2 focus-within:ring-primary/15">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      multiple
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title="发送截图（也支持 Ctrl+V 直接粘贴）"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-orange-100/70 hover:text-primary"
                    >
                      <ImagePlus className="h-4 w-4" />
                    </button>
                    {!activeTicket || creatingNew ? (
                      <button
                        type="button"
                        onClick={() => setShowOrderInput((prev) => !prev)}
                        title="关联订单号"
                        className={cn(
                          "flex h-8 shrink-0 items-center rounded-xl px-1.5 text-[11px] font-semibold transition",
                          showOrderInput || orderNo
                            ? "bg-orange-100 text-primary"
                            : "text-slate-500 hover:bg-orange-100/70 hover:text-primary"
                        )}
                      >
                        #订单
                      </button>
                    ) : null}
                    <textarea
                      ref={composerRef}
                      rows={1}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={handleKeyDown}
                      onPaste={handlePaste}
                      placeholder="输入消息，Enter 发送，支持粘贴截图…"
                      className="max-h-24 min-h-[32px] flex-1 resize-none bg-transparent py-1.5 text-[13px] leading-5 text-slate-800 placeholder:text-slate-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={sending || (!draft.trim() && pendingImages.length === 0)}
                      onClick={() => void handleSend()}
                      aria-label="发送消息"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-[#eb6f24] to-[#d85814] text-white shadow-xs transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        ) : null}

        {/* Floating Bubble Trigger Button */}
        <button
          type="button"
          data-testid="live-chat-bubble-trigger"
          onClick={togglePanel}
          aria-expanded={open && !panelClosing}
          aria-label={open && !panelClosing ? "收起在线客服" : "打开在线客服"}
          title={open && !panelClosing ? "收起在线客服" : "在线客服（实时回复同步工单）"}
          className="group relative flex h-[52px] w-[52px] items-center justify-center rounded-full bg-gradient-to-br from-[#f27c2e] via-[#e4621b] to-[#cf4e10] text-white shadow-[0_12px_28px_-6px_rgba(216,88,20,0.52),inset_0_1px_0_rgba(255,255,255,0.4)] transition-[transform,box-shadow,filter] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:scale-[1.04] hover:brightness-105 hover:shadow-[0_16px_34px_-6px_rgba(216,88,20,0.58),inset_0_1px_0_rgba(255,255,255,0.45)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2"
        >
          <span className="relative flex h-6 w-6 items-center justify-center">
            <MessageCircle
              aria-hidden="true"
              className={cn(
                "absolute h-5.5 w-5.5 transition-[transform,opacity] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]",
                open && !panelClosing
                  ? "rotate-90 scale-75 opacity-0"
                  : "rotate-0 scale-100 opacity-100 group-hover:scale-105"
              )}
            />
            <X
              aria-hidden="true"
              className={cn(
                "absolute h-5 w-5 transition-[transform,opacity] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]",
                open && !panelClosing
                  ? "rotate-0 scale-100 opacity-100"
                  : "-rotate-90 scale-75 opacity-0"
              )}
            />
          </span>

          {/* Subtle online indicator with breathing halo */}
          {!(open && !panelClosing) && counts.unread === 0 ? (
            <span aria-hidden="true" className="absolute right-0.5 top-0.5 flex h-3 w-3 items-center justify-center">
              <span className="live-chat-online-ring absolute inset-0 rounded-full bg-emerald-400" />
              <span className="relative h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-white" />
            </span>
          ) : null}

          {/* Unread merchant reply badge */}
          {counts.unread > 0 ? (
            <span
              data-testid="live-chat-unread-badge"
              className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white shadow-sm ring-2 ring-white transition-transform duration-200"
            >
              {counts.unread > 99 ? "99+" : counts.unread}
            </span>
          ) : null}
        </button>
      </div>

      {/* Click-to-zoom Image Lightbox with enter/exit choreography */}
      {previewImage ? (
        <div
          role="dialog"
          aria-modal="true"
          onClick={closeLightbox}
          className={cn(
            "fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs",
            lightboxClosing ? "live-chat-lightbox-exit" : "live-chat-lightbox-enter"
          )}
        >
          <button
            type="button"
            onClick={closeLightbox}
            aria-label="关闭大图预览"
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewImage}
            alt="聊天大图预览"
            onClick={(e) => e.stopPropagation()}
            className={cn(
              "max-h-[88dvh] max-w-[92vw] rounded-2xl object-contain shadow-2xl",
              lightboxClosing ? "live-chat-lightbox-img-exit" : "live-chat-lightbox-img-enter"
            )}
          />
        </div>
      ) : null}
    </>
  );
}
