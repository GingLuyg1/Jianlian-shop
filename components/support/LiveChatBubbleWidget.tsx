"use client";

import { useTicketReceipts } from "@/hooks/use-ticket-receipts";
import { buildMessageReplyExcerpt, isUnreadMessage, isPureImageTicketMessage, type TicketCounts, type TicketItem, type TicketMessage, type TicketMessageReplyQuote } from "@/lib/tickets/types";

import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type ChangeEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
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
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { usePublicAuthProfile } from "@/components/auth/AuthProfileProvider";
import ChatMessageContextMenu, { type ChatContextMenuState } from "@/components/support/ChatMessageContextMenu";
import { ChatEmojiPickerPopover } from "@/components/support/ChatEmojiPickerPopover";
import {
  ChatComposerReplyBar,
  ChatMessageReplyBubble,
  ChatQuickReplyButton,
} from "@/components/support/ChatReplyQuote";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { OPEN_LIVE_CHAT_EVENT } from "@/lib/support/open-public-support";
import {
  clearTabTitleSupportFlash,
  detectNewSupportReplies,
  flashTabTitleForSupportReply,
  installSupportAudioUnlock,
  isSupportSoundMuted,
  playSupportReplyChime,
  seedKnownSupportMessageIds,
  setSupportSoundMuted,
  subscribeSupportSoundPref,
} from "@/lib/support/chat-notification-sound";
import { compressTicketImageFile } from "@/lib/tickets/client-image-compress";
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
const POLL_ACTIVE_CLOSED_MS = 15000;
const POLL_HIDDEN_ACTIVE_MS = 30000;
// Egress guard: closed-panel polling only refreshes the unread badge when idle;
// active processing tickets poll faster so reply chimes arrive promptly.
const POLL_CLOSED_MS = 120000;
const PANEL_EXIT_MS = 290;
const LIGHTBOX_EXIT_MS = 160;
const BUBBLE_SIZE = 52;
const DOCK_HIDDEN_OFFSET = 0; // Keep bubble fully within viewport safe area (no right-edge clipping)
const DOCK_REVEAL_INSET = 18;
const PROXIMITY_RADIUS_PX = 112;
const DRAG_THRESHOLD_PX = 6;
const DOCK_STORAGE_KEY = "jianlian_live_chat_dock_v1";

type DockSide = "left" | "right";

function clampValue(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function getSafeVerticalBounds(viewportHeight: number, viewportWidth = 1280) {
  const minTop = 72;
  // On mobile (< 768px), reserve extra bottom clearance so the bubble never overlaps bottom tab bar or sticky checkout/submit CTAs
  const bottomReserve = viewportWidth < 768 ? 148 : 88;
  const maxTop = Math.max(minTop, viewportHeight - BUBBLE_SIZE - bottomReserve);
  return { minTop, maxTop };
}

async function compressChatImageFile(file: File): Promise<string> {
  if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
    throw new Error("仅支持 PNG / JPG / WebP 格式图片");
  }
  const result = await compressTicketImageFile(file);
  return result.dataUrl;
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
  const [panelMorphExpanded, setPanelMorphExpanded] = useState(false);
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
  const hasLoadedOnceRef = useRef(false);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [orderNo, setOrderNo] = useState("");
  const [showOrderInput, setShowOrderInput] = useState(false);
  const [draft, setDraft] = useState("");
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const [replyTarget, setReplyTarget] = useState<TicketMessageReplyQuote | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const highlightTimerRef = useRef<number | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [lightboxClosing, setLightboxClosing] = useState(false);
  const [contextMenu, setContextMenu] = useState<ChatContextMenuState | null>(null);
  const [modifyingMsgId, setModifyingMsgId] = useState<string | null>(null);

  // Edge-docked half-hidden + proximity-reveal + free pointer drag state
  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? window.innerHeight : 800,
  });
  const [dockSide, setDockSide] = useState<DockSide>("right");
  const [topRatio, setTopRatio] = useState<number>(0.76);
  const [hasCustomDock, setHasCustomDock] = useState(false);
  const [nearPointer, setNearPointer] = useState(false);
  const [isBubbleHovered, setIsBubbleHovered] = useState(false);
  const [isBubbleFocused, setIsBubbleFocused] = useState(false);
  const [recentDropReveal, setRecentDropReveal] = useState(false);
  const [recentReplyPulse, setRecentReplyPulse] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragPos, setDragPos] = useState<{ left: number; top: number } | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const mutationEpochRef = useRef<number>(0);
  const inFlightMutationsRef = useRef<number>(0);
  const lastRevisionRef = useRef<number | null>(null);
  const ticketsRef = useRef<TicketItem[]>([]);
  ticketsRef.current = tickets;
  const panelExitTimerRef = useRef<number | null>(null);
  const morphRafRef = useRef<{ outer: number | null; inner: number | null }>({ outer: null, inner: null });
  const lightboxExitTimerRef = useRef<number | null>(null);
  const proximityHideTimerRef = useRef<number | null>(null);
  const dropRevealTimerRef = useRef<number | null>(null);
  const replyPulseTimerRef = useRef<number | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const panelClosingRef = useRef(panelClosing);
  panelClosingRef.current = panelClosing;
  const suppressClickRef = useRef(false);
  const dragSessionRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originLeft: number;
    originTop: number;
    moved: boolean;
  } | null>(null);
  const prevRouteKeyRef = useRef<string>(routeKey);

  const cancelMorphFrames = useCallback(() => {
    if (morphRafRef.current.outer !== null) {
      window.cancelAnimationFrame(morphRafRef.current.outer);
      morphRafRef.current.outer = null;
    }
    if (morphRafRef.current.inner !== null) {
      window.cancelAnimationFrame(morphRafRef.current.inner);
      morphRafRef.current.inner = null;
    }
  }, []);

  const prefersReducedMotion = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const openPanel = useCallback(() => {
    if (panelExitTimerRef.current !== null) {
      window.clearTimeout(panelExitTimerRef.current);
      panelExitTimerRef.current = null;
    }
    cancelMorphFrames();
    setPanelClosing(false);
    setPanelRendered(true);
    setOpen(true);
    if (prefersReducedMotion()) {
      setPanelMorphExpanded(true);
      return;
    }
    setPanelMorphExpanded(false);
    morphRafRef.current.outer = window.requestAnimationFrame(() => {
      morphRafRef.current.outer = null;
      morphRafRef.current.inner = window.requestAnimationFrame(() => {
        morphRafRef.current.inner = null;
        setPanelMorphExpanded(true);
      });
    });
  }, [cancelMorphFrames]);

  const closePanel = useCallback(() => {
    cancelMorphFrames();
    if (!panelRendered) {
      setOpen(false);
      setPanelMorphExpanded(false);
      return;
    }
    setOpen(false);
    setPanelClosing(true);
    setPanelMorphExpanded(false);
    if (panelExitTimerRef.current !== null) {
      window.clearTimeout(panelExitTimerRef.current);
    }
    const exitMs = prefersReducedMotion() ? 0 : PANEL_EXIT_MS;
    panelExitTimerRef.current = window.setTimeout(() => {
      setPanelRendered(false);
      setPanelClosing(false);
      setPanelMorphExpanded(false);
      panelExitTimerRef.current = null;
    }, exitMs);
  }, [panelRendered, cancelMorphFrames]);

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

  const startReplyToMessage = useCallback((msg: TicketMessage) => {
    if (msg.recalled || msg.id.startsWith("optimistic-")) return;
    setReplyTarget({
      messageId: msg.id,
      sender: msg.sender,
      senderName: msg.sender === "support" ? msg.senderName || "Jianlian 官方客服" : "我",
      excerpt: buildMessageReplyExcerpt(msg, 120),
    });
    window.requestAnimationFrame(() => composerRef.current?.focus());
  }, []);

  const jumpToMessage = useCallback((messageId: string) => {
    const el = document.querySelector<HTMLElement>(`[data-livechat-msg-id="${CSS.escape(messageId)}"]`);
    if (!el) {
      toast.info("原消息不在当前会话中");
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
  }, [selectedTicketId, creatingNew]);

  useEffect(() => {
    return () => {
      if (panelExitTimerRef.current !== null) window.clearTimeout(panelExitTimerRef.current);
      cancelMorphFrames();
      if (lightboxExitTimerRef.current !== null) window.clearTimeout(lightboxExitTimerRef.current);
      if (proximityHideTimerRef.current !== null) window.clearTimeout(proximityHideTimerRef.current);
      if (dropRevealTimerRef.current !== null) window.clearTimeout(dropRevealTimerRef.current);
      if (replyPulseTimerRef.current !== null) window.clearTimeout(replyPulseTimerRef.current);
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, [cancelMorphFrames]);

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

  // Restore saved bubble dock side & vertical position and track viewport resizes
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(DOCK_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { side?: unknown; topRatio?: unknown };
        if (parsed.side === "left" || parsed.side === "right") {
          setDockSide(parsed.side);
          setHasCustomDock(true);
        }
        if (typeof parsed.topRatio === "number" && Number.isFinite(parsed.topRatio)) {
          setTopRatio(clampValue(parsed.topRatio, 0.08, 0.92));
          setHasCustomDock(true);
        }
      }
    } catch {
      // Ignore storage read failures
    }

    const handleResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const isCheckoutSidebarRoute = /^\/(?:en\/)?(?:products\/[^/]+|checkout)(?:\/|$)/.test(pathname ?? "");
  const tuckBubbleCorner =
    !hasCustomDock && isCheckoutSidebarRoute && viewport.width >= 1024 && dockSide === "right";
  const effectiveDockInset = tuckBubbleCorner ? 8 : DOCK_REVEAL_INSET;

  const dockedTop = useMemo(() => {
    if (tuckBubbleCorner) {
      return Math.max(72, viewport.height - BUBBLE_SIZE - 12);
    }
    const { minTop, maxTop } = getSafeVerticalBounds(viewport.height, viewport.width);
    return Math.round(clampValue(viewport.height * topRatio, minTop, maxTop));
  }, [topRatio, tuckBubbleCorner, viewport.height, viewport.width]);

  const bubbleExpanded =
    isDragging ||
    (open && !panelClosing) ||
    nearPointer ||
    isBubbleHovered ||
    isBubbleFocused ||
    recentDropReveal;

  const dockedLeft = useMemo(() => {
    const safeMinLeft = effectiveDockInset;
    const safeMaxLeft = Math.max(safeMinLeft, viewport.width - BUBBLE_SIZE - effectiveDockInset);
    if (dockSide === "left") {
      return safeMinLeft;
    }
    return safeMaxLeft;
  }, [dockSide, effectiveDockInset, viewport.width]);

  const currentLeft = dockedLeft;
  const currentTop = dockedTop;
  const dragPosRef = useRef<{ left: number; top: number } | null>(null);

  // Proximity listener retired: DOCK_HIDDEN_OFFSET is 0 so global pointermove tracking is unnecessary.

  const handleBubblePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    suppressClickRef.current = false;
    dragSessionRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originLeft: currentLeft,
      originTop: currentTop,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore pointer capture errors on synthetic events
    }
  };

  const handleBubblePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const dx = event.clientX - session.startClientX;
    const dy = event.clientY - session.startClientY;
    if (!session.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;

    if (!session.moved) {
      session.moved = true;
      suppressClickRef.current = true;
      setIsDragging(true);
    }

    const { minTop, maxTop } = getSafeVerticalBounds(viewport.height, viewport.width);
    const nextLeft = clampValue(
      session.originLeft + dx,
      DOCK_REVEAL_INSET,
      Math.max(DOCK_REVEAL_INSET, viewport.width - BUBBLE_SIZE - DOCK_REVEAL_INSET)
    );
    const nextTop = clampValue(session.originTop + dy, minTop, maxTop);
    dragPosRef.current = { left: nextLeft, top: nextTop };
    const offsetX = nextLeft - session.originLeft;
    const offsetY = nextTop - session.originTop;
    event.currentTarget.style.transform = `translate3d(${offsetX}px, ${offsetY}px, 0)`;
  };

  const finishBubbleDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    dragSessionRef.current = null;
    event.currentTarget.style.transform = "";
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release failures
    }

    if (!session.moved) {
      dragPosRef.current = null;
      return;
    }

    const latestDrag = dragPosRef.current;
    dragPosRef.current = null;
    const finalLeft = latestDrag ? latestDrag.left : session.originLeft;
    const finalTop = latestDrag ? latestDrag.top : session.originTop;
    const centerX = finalLeft + BUBBLE_SIZE / 2;
    const nextSide: DockSide = centerX < viewport.width / 2 ? "left" : "right";
    const { minTop, maxTop } = getSafeVerticalBounds(viewport.height, viewport.width);
    const clampedTop = clampValue(finalTop, minTop, maxTop);
    const nextRatio = clampValue(clampedTop / Math.max(1, viewport.height), 0.08, 0.92);

    setDockSide(nextSide);
    setTopRatio(nextRatio);
    setHasCustomDock(true);
    setIsDragging(false);
    setDragPos(null);

    try {
      window.localStorage.setItem(
        DOCK_STORAGE_KEY,
        JSON.stringify({ side: nextSide, topRatio: Number(nextRatio.toFixed(4)) })
      );
    } catch {
      // Ignore storage write failures
    }

    setRecentDropReveal(true);
    if (dropRevealTimerRef.current !== null) {
      window.clearTimeout(dropRevealTimerRef.current);
    }
    dropRevealTimerRef.current = window.setTimeout(() => {
      setRecentDropReveal(false);
      dropRevealTimerRef.current = null;
    }, 950);
  };

  const handleBubbleClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    togglePanel();
  };

  const handleCopyMessage = useCallback(async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      toast.success("已复制消息内容");
    } catch {
      toast.error("复制失败，请手动复制");
    }
  }, []);

  const broadcastTicketsSync = useCallback((nextTickets: TicketItem[], nextCounts?: TicketCounts, revision?: number) => {
    if (typeof revision === "number" && Number.isFinite(revision)) {
      lastRevisionRef.current = revision;
    }
    try {
      window.dispatchEvent(
        new CustomEvent("jianlian-tickets-synced", {
          detail: { tickets: nextTickets, counts: nextCounts, revision },
        })
      );
    } catch {
      // ignore event dispatch errors
    }
  }, []);

  const handleMessageModify = useCallback(async (ticketId: string, messageId: string, mode: "recall" | "delete") => {
    if (messageId.startsWith("optimistic-")) {
      toast.info("消息正在发送中，请稍候片刻再操作");
      return;
    }
    const prevTicketsSnapshot = ticketsRef.current;
    mutationEpochRef.current += 1;
    inFlightMutationsRef.current += 1;
    setModifyingMsgId(messageId);

    // Optimistic UI update (<16ms instant feedback)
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
        counts?: TicketCounts;
        revision?: number;
        error?: string;
      } | null;
      if (!res.ok) {
        setTickets(prevTicketsSnapshot);
        toast.error(data?.error || (mode === "recall" ? "撤回失败" : "删除失败"));
        return;
      }
      if (data && Array.isArray(data.tickets)) {
        setTickets(data.tickets);
        if (data.counts) setCounts(data.counts);
        broadcastTicketsSync(data.tickets, data.counts, data.revision);
      }
      toast.success(mode === "recall" ? "已撤回该条消息" : "已删除该条消息");
    } catch {
      setTickets(prevTicketsSnapshot);
      toast.error("网络异常，请稍后重试");
    } finally {
      inFlightMutationsRef.current = Math.max(0, inFlightMutationsRef.current - 1);
      setModifyingMsgId((curr) => (curr === messageId ? null : curr));
    }
  }, [broadcastTicketsSync]);

  const morphGeometry = useMemo(() => {
    const bubbleSize = viewport.width < 768 ? 44 : BUBBLE_SIZE;
    const bubbleLeft =
      dockSide === "left"
        ? DOCK_REVEAL_INSET
        : Math.max(DOCK_REVEAL_INSET, viewport.width - bubbleSize - DOCK_REVEAL_INSET);
    const bubbleTop = currentTop;
    const winWidth = Math.min(356, Math.max(280, viewport.width - 24));
    const winHeight = Math.min(540, Math.max(360, viewport.height - 104));
    const horizontalInset = viewport.width < 768 ? 12 : DOCK_REVEAL_INSET;
    const winLeft =
      dockSide === "left"
        ? horizontalInset
        : Math.max(12, viewport.width - winWidth - horizontalInset);
    const preferAbove = bubbleTop + bubbleSize / 2 > viewport.height * 0.5;
    const desiredTop = preferAbove ? bubbleTop + bubbleSize - winHeight : bubbleTop;
    const winTop = Math.round(
      clampValue(desiredTop, 16, Math.max(16, viewport.height - winHeight - 16))
    );
    const orbRadius = Math.round(bubbleSize / 2);
    const insetTop = Math.max(0, Math.round(bubbleTop - winTop));
    const insetRight = Math.max(0, Math.round(winLeft + winWidth - (bubbleLeft + bubbleSize)));
    const insetBottom = Math.max(0, Math.round(winTop + winHeight - (bubbleTop + bubbleSize)));
    const insetLeft = Math.max(0, Math.round(bubbleLeft - winLeft));
    const originX = Math.round(insetLeft + bubbleSize / 2);
    const originY = Math.round(insetTop + bubbleSize / 2);
    const orbClipPath = `inset(${insetTop}px ${insetRight}px ${insetBottom}px ${insetLeft}px round ${orbRadius}px)`;
    const expandedClipPath = "inset(0px 0px 0px 0px round 22px)";
    return {
      bubbleSize,
      bubbleLeft,
      bubbleTop,
      winWidth,
      winHeight,
      winLeft,
      winTop,
      preferAbove,
      orbRadius,
      insetTop,
      insetRight,
      insetBottom,
      insetLeft,
      originX,
      originY,
      orbClipPath,
      expandedClipPath,
    };
  }, [currentTop, dockSide, viewport.height, viewport.width]);

  const chatStageStyle = useMemo(
    () => ({
      left: morphGeometry.winLeft,
      top: morphGeometry.winTop,
      width: morphGeometry.winWidth,
      height: morphGeometry.winHeight,
      transformOrigin: `${morphGeometry.originX}px ${morphGeometry.originY}px`,
    }),
    [morphGeometry]
  );

  const chatWindowStyle = useMemo(
    () => ({
      clipPath: panelMorphExpanded ? morphGeometry.expandedClipPath : morphGeometry.orbClipPath,
    }),
    [panelMorphExpanded, morphGeometry]
  );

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
      if (target instanceof Element && target.closest('[data-testid="chat-message-context-menu"]')) return;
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
      // Never let a background poll race with an in-flight send/recall/delete mutation
      if (silent && inFlightMutationsRef.current > 0) return;
      const reqEpoch = mutationEpochRef.current;
      if (!silent) setLoading(true);
      try {
        const revParam = silent && lastRevisionRef.current ? `?sinceRev=${lastRevisionRef.current}` : "";
        const res = await fetch(`/api/tickets${revParam}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          unchanged?: boolean;
          revision?: number;
          tickets?: TicketItem[];
          counts?: TicketCounts;
        };
        // Discard stale poll response if any mutation happened while poll was in flight
        if (mutationEpochRef.current !== reqEpoch || inFlightMutationsRef.current > 0) {
          return;
        }
        if (typeof data.revision === "number" && Number.isFinite(data.revision)) {
          lastRevisionRef.current = data.revision;
        }
        if (data.unchanged) {
          hasLoadedOnceRef.current = true;
          setHasLoadedOnce(true);
          return;
        }
        const nextTickets = Array.isArray(data.tickets) ? data.tickets : [];
        if (!hasLoadedOnceRef.current) {
          seedKnownSupportMessageIds(nextTickets);
        } else {
          const freshReplies = detectNewSupportReplies(nextTickets);
          if (freshReplies.length > 0) {
            playSupportReplyChime();
            if (typeof document !== "undefined" && document.hidden) {
              flashTabTitleForSupportReply();
            }
            if (!openRef.current || panelClosingRef.current) {
              setRecentReplyPulse(true);
              if (replyPulseTimerRef.current !== null) {
                window.clearTimeout(replyPulseTimerRef.current);
              }
              replyPulseTimerRef.current = window.setTimeout(() => {
                setRecentReplyPulse(false);
                replyPulseTimerRef.current = null;
              }, 3500);
              const first = freshReplies[0];
              toast.info(`客服有新回复：${first.excerpt}`, {
                action: {
                  label: "立即查看",
                  onClick: () => {
                    setSelectedTicketId(first.ticketId);
                    setCreatingNew(false);
                    setView("chat");
                    openPanel();
                  },
                },
              });
            }
          }
        }
        setTickets(nextTickets);
        if (data.counts) setCounts(data.counts);
        hasLoadedOnceRef.current = true;
        setHasLoadedOnce(true);
      } catch {
        // silent network fallback on background poll
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [user]
  );

  // Stay instantly synced when /tickets mutates tickets in the same tab
  useEffect(() => {
    const onExternalTicketsSync = (event: Event) => {
      const detail = (event as CustomEvent<{ tickets?: TicketItem[]; counts?: TicketCounts; revision?: number }>).detail;
      if (!detail || !Array.isArray(detail.tickets)) return;
      if (inFlightMutationsRef.current > 0) return;
      mutationEpochRef.current += 1;
      if (typeof detail.revision === "number") {
        lastRevisionRef.current = detail.revision;
      }
      if (!hasLoadedOnceRef.current) {
        seedKnownSupportMessageIds(detail.tickets);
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
      if (detail.counts) setCounts(detail.counts);
      hasLoadedOnceRef.current = true;
      setHasLoadedOnce(true);
    };
    window.addEventListener("jianlian-tickets-synced", onExternalTicketsSync);
    return () => window.removeEventListener("jianlian-tickets-synced", onExternalTicketsSync);
  }, []);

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
      hasLoadedOnceRef.current = false;
      setHasLoadedOnce(false);
      return;
    }
    void fetchTickets(hasLoadedOnceRef.current);
  }, [user, fetchTickets]);

  const hasProcessingTicket = useMemo(
    () => counts.processing > 0 || tickets.some((t) => t.status === "processing"),
    [counts.processing, tickets]
  );

  // Smart tiered polling for merchant replies:
  // - open & visible: 6s
  // - closed & visible with processing ticket: 15s (prompt chime)
  // - closed & visible without processing ticket: 120s (egress guard)
  // - hidden tab with processing ticket: 30s (chime + tab title flash)
  useEffect(() => {
    if (!user) return;
    if (open) {
      clearTabTitleSupportFlash();
      void fetchTickets(hasLoadedOnceRef.current);
    }
    const intervalMs = open
      ? POLL_OPEN_MS
      : hasProcessingTicket
        ? POLL_ACTIVE_CLOSED_MS
        : POLL_CLOSED_MS;
    let lastHiddenCheckAt = 0;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchTickets(true);
        return;
      }
      if (hasProcessingTicket) {
        const nowMs = Date.now();
        if (nowMs - lastHiddenCheckAt >= POLL_HIDDEN_ACTIVE_MS) {
          lastHiddenCheckAt = nowMs;
          void fetchTickets(true);
        }
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [user, open, hasProcessingTicket, fetchTickets]);

  const action: "mark_read" = "mark_read";
  useTicketReceipts("chat", open && view === "chat" && user ? activeTicket?.id : undefined, tickets, setTickets, action);

  useEffect(() => {
    const unread = tickets.filter(ticket => ticket.hasUnreadReply).length;
    setCounts(previous => previous.unread === unread ? previous : { ...previous, unread });
  }, [tickets]);

  // Scroll to newest message when opening chat or receiving messages
  const messageCount = activeTicket?.messages.length ?? 0;
  useEffect(() => {
    if (!open || view !== "chat") return;
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [open, view, activeTicket?.id, messageCount]);

  // Focus textarea when opening (skip auto-focus on narrow mobile screens to avoid keyboard covering composer)
  useEffect(() => {
    if (open && view === "chat" && user && (typeof window === "undefined" || window.innerWidth >= 768)) {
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

    const isReplyingExisting = Boolean(activeTicket && !creatingNew);
    const targetTicketId = isReplyingExisting ? activeTicket!.id : null;
    const prevTicketsSnapshot = ticketsRef.current;
    const prevDraft = draft;
    const prevImages = pendingImages;
    const prevReplyTarget = isReplyingExisting && !overrideText ? replyTarget : null;
    const optimisticId = `optimistic-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    mutationEpochRef.current += 1;
    inFlightMutationsRef.current += 1;
    setSending(true);

    // Clear composer & show optimistic message immediately (<16ms perceived latency)
    if (!overrideText) {
      setDraft("");
      setPendingImages([]);
      setReplyTarget(null);
    }
    if (isReplyingExisting && targetTicketId) {
      const nowStr = new Date().toISOString().replace("T", " ").slice(0, 19);
      setTickets((prev) =>
        prev.map((t) =>
          t.id === targetTicketId
            ? {
                ...t,
                status: "processing",
                updatedAt: nowStr,
                messages: [
                  ...t.messages,
                  {
                    id: optimisticId,
                    sender: "user" as const,
                    senderName: user.email || "我",
                    content: text || "（补充附件截图）",
                    images: imagesToSend.length > 0 ? imagesToSend : undefined,
                    ...(prevReplyTarget ? { replyTo: prevReplyTarget } : {}),
                    createdAt: nowStr,
                  },
                ],
              }
            : t
        )
      );
    }

    try {
      const payload = isReplyingExisting
        ? {
            action: "reply",
            ticketId: targetTicketId!,
            content: text,
            images: imagesToSend.length > 0 ? imagesToSend : undefined,
            replyToMessageId: prevReplyTarget?.messageId,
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
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        ticket?: TicketItem;
        tickets?: TicketItem[];
        counts?: TicketCounts;
        revision?: number;
      };
      if (!res.ok) {
        if (isReplyingExisting) setTickets(prevTicketsSnapshot);
        if (!overrideText) {
          setDraft(prevDraft);
          setPendingImages(prevImages);
          setReplyTarget(prevReplyTarget);
        }
        toast.error(data.error || "消息发送失败，请稍后重试");
        return;
      }

      if (Array.isArray(data.tickets)) {
        setTickets(data.tickets);
        if (data.counts) setCounts(data.counts);
        broadcastTicketsSync(data.tickets, data.counts, data.revision);
      }
      if (data.ticket?.id) {
        setSelectedTicketId(data.ticket.id);
        setCreatingNew(false);
      }
      setOrderNo("");
      setShowOrderInput(false);
    } catch {
      if (isReplyingExisting) setTickets(prevTicketsSnapshot);
      if (!overrideText) {
        setDraft(prevDraft);
        setPendingImages(prevImages);
        setReplyTarget(prevReplyTarget);
      }
      toast.error("网络异常，消息发送失败，请稍后重试");
    } finally {
      inFlightMutationsRef.current = Math.max(0, inFlightMutationsRef.current - 1);
      setSending(false);
    }
  };

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(128, Math.max(66, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
  }, [draft, activeTicket?.id, creatingNew, view, open, panelRendered]);

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape" && replyTarget) {
      event.preventDefault();
      setReplyTarget(null);
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void handleSend();
    }
  };

  const loginHref = pathname && pathname !== "/login" ? `/login?redirect=${encodeURIComponent(pathname)}` : "/login";

  return (
    <>
      {/* Floating Launcher Bubble (Edge Half-Hidden + Proximity Reveal + Draggable) + Chat Window */}
      <div ref={rootRef} data-testid="live-chat-bubble-root">
        {panelRendered ? (
          <div
            data-morph-state={panelMorphExpanded ? "expanded" : "orb"}
            data-state={panelClosing ? "closing" : "open"}
            style={chatStageStyle}
            className="live-chat-morph-stage fixed z-[61]"
          >
            <section
              aria-label="Jianlian 在线客服对话窗"
              data-testid="live-chat-window"
              data-state={panelClosing ? "closing" : "open"}
              data-morph-state={panelMorphExpanded ? "expanded" : "orb"}
              style={chatWindowStyle}
              className={cn(
                "live-chat-morph-shell relative h-full w-full overflow-hidden rounded-[22px] border border-orange-200/80 bg-white/95 backdrop-blur-xl",
                panelClosing ? "live-chat-panel-exit" : "live-chat-panel-enter"
              )}
            >
              {/* Exact orb overlay anchored at the launcher coordinates (never stretches into a full-screen orange curtain) */}
              <div
                aria-hidden="true"
                style={{
                  left: morphGeometry.insetLeft - 1,
                  top: morphGeometry.insetTop - 1,
                  width: morphGeometry.bubbleSize,
                  height: morphGeometry.bubbleSize,
                }}
                className="live-chat-morph-orb flex items-center justify-center rounded-full text-white"
              >
                <MessageCircle className="h-5.5 w-5.5" />
              </div>

              {/* Full-size content canvas: zero reflow/squish during clip-path morph */}
              <div className="live-chat-morph-content relative flex h-full w-full flex-col overflow-hidden">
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
                <button
                  type="button"
                  onClick={handleToggleSound}
                  title={soundMuted ? "开启客服回复提示音" : "静音客服回复提示音"}
                  aria-label={soundMuted ? "开启客服回复提示音" : "静音客服回复提示音"}
                  aria-pressed={!soundMuted}
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-xl transition-colors",
                    soundMuted
                      ? "bg-white/10 text-orange-100/75 hover:bg-white/20 hover:text-white"
                      : "bg-white/15 text-white hover:bg-white/25"
                  )}
                >
                  {soundMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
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
                      href="/tickets"
                      onClick={closePanel}
                      title="前往完整工单中心"
                      aria-label="前往完整工单中心"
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
                              {ticket.status === "completed" ? "已解决" : "处理中"}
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
                        {activeTicket.status === "completed" ? "已解决" : "处理中"}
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
                      const isRecalled = Boolean(msg.recalled);
                      const isOptimistic = msg.id.startsWith("optimistic-");
                      const canManageOwn = !isSupport && !isOptimistic;
                      const referencedRecalled = Boolean(
                        msg.replyTo &&
                          activeTicket.messages.some(
                            (m) => m.id === msg.replyTo?.messageId && Boolean(m.recalled)
                          )
                      );
                      return (
                        <div
                          key={msg.id}
                          data-livechat-msg-id={msg.id}
                          data-receipt-surface="chat"
                          data-source-ticket={activeTicket.id}
                          data-receipt-message={isUnreadMessage(msg, "user") ? msg.id : undefined}
                          onContextMenu={(event) => {
                            if (isOptimistic || (isRecalled && !canManageOwn)) return;
                            event.preventDefault();
                            setContextMenu({
                              x: event.clientX,
                              y: event.clientY,
                              ticketId: activeTicket.id,
                              messageId: msg.id,
                              content: msg.content || "",
                              sender: msg.sender,
                              senderName: isSupport ? msg.senderName || "Jianlian 官方客服" : "我",
                              replyExcerpt: buildMessageReplyExcerpt(msg, 120),
                              canReply: !isRecalled && !isOptimistic,
                              canRecall: canManageOwn,
                              canDelete: canManageOwn,
                              recalled: isRecalled,
                            });
                          }}
                          className={cn(
                            "group/msg live-chat-msg-enter flex flex-col gap-1",
                            isRecalled ? "items-center" : isSupport ? "items-start" : "items-end"
                          )}
                        >
                          {isRecalled ? (
                            <span className="rounded-full border border-slate-200/80 bg-slate-100/80 px-3 py-1 text-[11px] text-slate-400">
                              {msg.recalledBy === "support" ? "客服撤回了一条消息" : "你撤回了一条消息"}
                            </span>
                          ) : (
                            <>
                              <div className="flex items-center gap-1.5 px-1 text-[10.5px] text-slate-400">
                                <span>{isSupport ? msg.senderName || "Jianlian 官方客服" : "我"}</span>
                                <span>·</span>
                                <span>{formatShortTime(msg.createdAt)}</span>
                                {!isSupport && <span className="ml-auto pl-1 text-[10px] text-slate-500" title={msg.readAt}>{msg.id.startsWith("optimistic-") ? "发送中" : msg.readAt ? "已读" : "未读"}</span>}
                              </div>
                              <div
                                className={cn(
                                  "flex max-w-full items-center gap-1.5",
                                  isSupport ? "flex-row" : "flex-row-reverse"
                                )}
                              >
                                <div
                                  title={canManageOwn ? "右键可回复、复制、撤回或删除此消息" : "右键可回复或复制消息内容"}
                                  className={cn(
                                    "max-w-[84%] break-words rounded-2xl text-[13px] leading-relaxed transition-all",
                                    modifyingMsgId === msg.id && "opacity-60",
                                    isOptimistic && "opacity-80",
                                    highlightedMsgId === msg.id && "ring-2 ring-[#df7334] ring-offset-2 ring-offset-white",
                                    isPureImageTicketMessage(msg)
                                      ? "bg-transparent p-0 shadow-none"
                                      : isSupport
                                        ? "rounded-tl-sm border border-orange-100/90 bg-white px-3.5 py-2.5 text-slate-800 shadow-2xs"
                                        : "rounded-tr-sm bg-gradient-to-br from-[#eb6f24] to-[#d85814] px-3.5 py-2.5 text-white shadow-2xs"
                                  )}
                                >
                                  {msg.replyTo ? (
                                    <ChatMessageReplyBubble
                                      replyTo={msg.replyTo}
                                      isSelfBubble={!isSupport}
                                      isOriginalRecalled={referencedRecalled}
                                      onJumpToMessage={jumpToMessage}
                                      compact
                                    />
                                  ) : null}
                                  {msg.content && !isPureImageTicketMessage(msg) ? (
                                    <p className="whitespace-pre-wrap">{msg.content}</p>
                                  ) : null}
                                  {msg.images && msg.images.length > 0 ? (
                                    <div
                                      className={cn(
                                        isPureImageTicketMessage(msg) ? "mt-0" : "mt-2",
                                        msg.images.length === 1 ? "flex" : "grid grid-cols-2 gap-1.5"
                                      )}
                                    >
                                      {msg.images.map((imgUrl, idx) => (
                                        <button
                                          key={`${msg.id}-img-${idx}`}
                                          type="button"
                                          onClick={() => openLightbox(imgUrl)}
                                          className={cn(
                                            "overflow-hidden transition duration-200 hover:scale-[1.02] hover:opacity-95",
                                            msg.images!.length === 1
                                              ? "rounded-2xl border border-slate-200/80 bg-white/90 shadow-sm"
                                              : "rounded-lg border border-black/10 bg-white/80"
                                          )}
                                        >
                                          {/* eslint-disable-next-line @next/next/no-img-element */}
                                          <img
                                            src={imgUrl}
                                            alt="聊天图片"
                                            className={cn(
                                              msg.images!.length === 1
                                                ? "max-h-48 max-w-[200px] object-contain"
                                                : "h-24 w-full object-cover"
                                            )}
                                          />
                                        </button>
                                      ))}
                                    </div>
                                  ) : null}
                                </div>
                                {!isOptimistic ? (
                                  <ChatQuickReplyButton compact onClick={() => startReplyToMessage(msg)} />
                                ) : null}
                              </div>
                            </>
                          )}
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
                  {activeTicket && !creatingNew && replyTarget ? (
                    <ChatComposerReplyBar
                      replyTarget={replyTarget}
                      onCancel={() => setReplyTarget(null)}
                      compact
                    />
                  ) : null}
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

                  <div className="rounded-2xl border border-orange-200/80 bg-[#fffcf8] px-3 pt-2.5 pb-2 focus-within:border-primary/80 focus-within:ring-2 focus-within:ring-primary/15">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      multiple
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <textarea
                      ref={composerRef}
                      rows={3}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={handleKeyDown}
                      onPaste={handlePaste}
                      placeholder="输入消息，Enter 发送 / 粘贴截图（Shift+Enter 换行）"
                      className="block max-h-32 min-h-[66px] w-full resize-none overflow-y-auto bg-transparent text-[13px] leading-[22px] text-slate-800 placeholder:text-slate-400 focus:outline-none"
                    />
                    <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-orange-100/80 pt-1.5">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          title="发送截图（也支持 Ctrl+V 直接粘贴）"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-orange-100/70 hover:text-primary"
                        >
                          <ImagePlus className="h-4 w-4" />
                        </button>
                        <ChatEmojiPickerPopover
                          allowCustomStickers={false}
                          buttonTitle="插入表情或颜文字"
                          onSelectText={(emoji) => {
                            setDraft((prev) => `${prev}${emoji}`);
                            window.requestAnimationFrame(() => composerRef.current?.focus());
                          }}
                        />
                        {!activeTicket || creatingNew ? (
                          <button
                            type="button"
                            onClick={() => setShowOrderInput((prev) => !prev)}
                            title="关联订单号"
                            className={cn(
                              "flex h-8 shrink-0 items-center rounded-xl px-2 text-[11px] font-semibold transition",
                              showOrderInput || orderNo
                                ? "bg-orange-100 text-primary"
                                : "text-slate-500 hover:bg-orange-100/70 hover:text-primary"
                            )}
                          >
                            #订单
                          </button>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="hidden text-[10.5px] text-slate-400 sm:inline">Enter 发送</span>
                        <button
                          type="button"
                          disabled={sending || (!draft.trim() && pendingImages.length === 0)}
                          onClick={() => void handleSend()}
                          aria-label="发送消息"
                          className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-xl bg-gradient-to-r from-[#eb6f24] to-[#d85814] px-3.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          {sending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <>
                              <span>发送</span>
                              <Send className="h-3.5 w-3.5" />
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
              </div>
            </section>
          </div>
        ) : null}

        {/* Floating Bubble Trigger Button (Half-hidden on edge, pops out on hover/proximity, draggable) */}
        <button
          type="button"
          data-testid="live-chat-bubble-trigger"
          data-dock-side={dockSide}
          data-dock-state={isDragging ? "dragging" : bubbleExpanded ? "revealed" : "peeking"}
          onClick={handleBubbleClick}
          onPointerDown={handleBubblePointerDown}
          onPointerMove={handleBubblePointerMove}
          onPointerUp={finishBubbleDrag}
          onPointerCancel={finishBubbleDrag}
          onMouseEnter={() => setIsBubbleHovered(true)}
          onMouseLeave={() => setIsBubbleHovered(false)}
          onFocus={() => setIsBubbleFocused(true)}
          onBlur={() => setIsBubbleFocused(false)}
          aria-expanded={open && !panelClosing}
          aria-label={open && !panelClosing ? "收起在线客服" : "打开在线客服（按住可拖动位置）"}
          title={open && !panelClosing ? "收起在线客服" : "在线客服（靠近弹出 · 按住可拖动气泡位置）"}
          style={
            isDragging && dragPos
              ? {
                  left: `${dragPos.left}px`,
                  top: `${dragPos.top}px`,
                }
              : dockSide === "left"
                ? {
                    left: `${effectiveDockInset}px`,
                    top: `${currentTop}px`,
                  }
                : {
                    right: `${effectiveDockInset}px`,
                    top: `${currentTop}px`,
                  }
          }
          className={cn(
            "group fixed z-[59] flex h-11 w-11 md:h-[52px] md:w-[52px] touch-none select-none items-center justify-center rounded-full bg-gradient-to-br from-[#f27c2e] via-[#e4621b] to-[#cf4e10] text-white shadow-[0_12px_28px_-6px_rgba(216,88,20,0.52),inset_0_1px_0_rgba(255,255,255,0.4)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2",
            panelRendered
              ? "pointer-events-none opacity-0 transition-none"
              : isDragging
                ? "cursor-grabbing scale-[1.08] brightness-105 shadow-[0_20px_38px_-6px_rgba(216,88,20,0.62),inset_0_1px_0_rgba(255,255,255,0.45)] transition-none"
                : cn(
                    "cursor-grab transition-[left,right,top,transform,box-shadow,filter,opacity] duration-300 ease-apple hover:scale-[1.04] hover:brightness-105 hover:shadow-[0_16px_34px_-6px_rgba(216,88,20,0.58),inset_0_1px_0_rgba(255,255,255,0.45)] active:scale-95",
                    !bubbleExpanded && "opacity-95 shadow-[0_10px_22px_-6px_rgba(216,88,20,0.42),inset_0_1px_0_rgba(255,255,255,0.35)]",
                    recentReplyPulse && "ring-4 ring-orange-300/80 animate-bounce"
                  )
          )}
        >
          <span
            className="relative flex h-6 w-6 items-center justify-center transition-transform duration-300 ease-apple"
          >
            <MessageCircle
              aria-hidden="true"
              className={cn(
                "absolute h-5.5 w-5.5 transition-[transform,opacity] duration-250 ease-apple",
                open && !panelClosing
                  ? "rotate-90 scale-75 opacity-0"
                  : "rotate-0 scale-100 opacity-100 group-hover:scale-105"
              )}
            />
            <X
              aria-hidden="true"
              className={cn(
                "absolute h-5 w-5 transition-[transform,opacity] duration-250 ease-apple",
                open && !panelClosing
                  ? "rotate-0 scale-100 opacity-100"
                  : "-rotate-90 scale-75 opacity-0"
              )}
            />
          </span>

          {/* Subtle online indicator with breathing halo (stays visible on inner edge when peeking) */}
          {!(open && !panelClosing) && counts.unread === 0 ? (
            <span
              aria-hidden="true"
              className={cn(
                "absolute top-0.5 flex h-3 w-3 items-center justify-center transition-[left,right] duration-300",
                dockSide === "right" ? "left-0.5" : "right-0.5"
              )}
            >
              <span className="live-chat-online-ring absolute inset-0 rounded-full bg-emerald-400" />
              <span className="relative h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-white" />
            </span>
          ) : null}

          {/* Unread merchant reply badge (stays visible on inner edge when peeking) */}
          {counts.unread > 0 ? (
            <span
              data-testid="live-chat-unread-badge"
              className={cn(
                "absolute -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white shadow-sm ring-2 ring-white transition-transform duration-200",
                dockSide === "right" ? "-left-1" : "-right-1"
              )}
            >
              {counts.unread > 99 ? "99+" : counts.unread}
            </span>
          ) : null}
        </button>

        {/* Right-click context menu inside rootRef so interacting never auto-closes chat panel */}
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
            window.requestAnimationFrame(() => composerRef.current?.focus());
          }}
          onCopy={(content) => void handleCopyMessage(content)}
          onRecall={(ticketId, messageId) => void handleMessageModify(ticketId, messageId, "recall")}
          onDelete={(ticketId, messageId) => void handleMessageModify(ticketId, messageId, "delete")}
        />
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
