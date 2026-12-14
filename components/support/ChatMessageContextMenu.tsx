"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Reply, Trash2, Undo2 } from "lucide-react";

export interface ChatContextMenuState {
  x: number;
  y: number;
  ticketId: string;
  messageId: string;
  content: string;
  sender?: "user" | "support";
  senderName?: string;
  replyExcerpt?: string;
  canReply?: boolean;
  canRecall: boolean;
  canDelete: boolean;
  recalled?: boolean;
}

interface ChatMessageContextMenuProps {
  menu: ChatContextMenuState | null;
  busy?: boolean;
  onClose: () => void;
  onReply?: (menu: ChatContextMenuState) => void;
  onCopy?: (content: string) => void;
  onRecall?: (ticketId: string, messageId: string) => void;
  onDelete?: (ticketId: string, messageId: string) => void;
}

function computeClampedMenuPosition(x: number, y: number, width: number, height: number) {
  if (typeof window === "undefined") return { left: x, top: y };
  const margin = 8;
  const maxLeft = Math.max(margin, window.innerWidth - width - margin);
  const maxTop = Math.max(margin, window.innerHeight - height - margin);
  // Flip left/up cleanly when clicking near the right or bottom viewport edge
  const desiredLeft = x + width + margin > window.innerWidth ? x - width : x;
  const desiredTop = y + height + margin > window.innerHeight ? y - height : y;
  return {
    left: Math.round(Math.max(margin, Math.min(desiredLeft, maxLeft))),
    top: Math.round(Math.max(margin, Math.min(desiredTop, maxTop))),
  };
}

/**
 * 统一聊天消息右键菜单（通过 Portal 挂载至 document.body，彻底规避祖先节点 transform / backdrop-filter 导致 fixed 坐标偏移）：
 * - 精准跟随鼠标点击坐标，贴近视口边缘自动翻转防裁切
 * - 点击外部、滚轮滚动或按 Esc 自动关闭
 * - 统一提供「复制内容」「撤回消息」「删除消息」
 */
export default function ChatMessageContextMenu({
  menu,
  busy = false,
  onClose,
  onReply,
  onCopy,
  onRecall,
  onDelete,
}: ChatMessageContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 160, height: 128 });

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setSize((prev) =>
        Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
          ? prev
          : { width: rect.width, height: rect.height }
      );
    }
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current && menuRef.current.contains(event.target as Node)) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const handleScroll = () => onClose();

    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, { passive: true, capture: true });
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [menu, onClose]);

  if (!menu || typeof document === "undefined") return null;

  const showReply = Boolean(!menu.recalled && menu.canReply !== false && onReply);
  const showCopy = Boolean(!menu.recalled && menu.content.trim() && onCopy);
  const showRecall = Boolean(menu.canRecall && !menu.recalled && onRecall);
  const showDelete = Boolean(menu.canDelete && onDelete);

  if (!showReply && !showCopy && !showRecall && !showDelete) return null;

  const pos = computeClampedMenuPosition(menu.x, menu.y, size.width, size.height);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      data-testid="chat-message-context-menu"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      onContextMenu={(event) => event.preventDefault()}
      className="fixed z-[160] min-w-[152px] overflow-hidden rounded-2xl border border-orange-200/85 bg-white/95 p-1.5 text-xs shadow-[0_18px_42px_-12px_rgba(124,62,22,0.28),0_4px_14px_-4px_rgba(15,23,42,0.1)] backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150"
    >
      {showReply ? (
        <button
          type="button"
          role="menuitem"
          data-testid="chat-context-reply"
          disabled={busy}
          onClick={() => {
            onReply?.(menu);
            onClose();
          }}
          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-slate-700 transition-colors hover:bg-orange-50/90 hover:text-[#c2410c] disabled:opacity-50"
        >
          <Reply className="h-3.5 w-3.5 text-[#df7334]" />
          <span>回复消息</span>
        </button>
      ) : null}

      {showCopy ? (
        <button
          type="button"
          role="menuitem"
          disabled={busy}
          onClick={() => {
            onCopy?.(menu.content);
            onClose();
          }}
          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-slate-700 transition-colors hover:bg-orange-50/90 hover:text-slate-950 disabled:opacity-50"
        >
          <Copy className="h-3.5 w-3.5 text-slate-500" />
          <span>复制内容</span>
        </button>
      ) : null}

      {showRecall ? (
        <button
          type="button"
          role="menuitem"
          data-testid="chat-context-recall"
          disabled={busy}
          onClick={() => {
            onRecall?.(menu.ticketId, menu.messageId);
            onClose();
          }}
          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-amber-700 transition-colors hover:bg-amber-50/90 disabled:opacity-50"
        >
          <Undo2 className="h-3.5 w-3.5 text-amber-600" />
          <span>撤回消息</span>
        </button>
      ) : null}

      {showDelete ? (
        <button
          type="button"
          role="menuitem"
          data-testid="chat-context-delete"
          disabled={busy}
          onClick={() => {
            onDelete?.(menu.ticketId, menu.messageId);
            onClose();
          }}
          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-rose-600 transition-colors hover:bg-rose-50/90 disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5 text-rose-500" />
          <span>删除消息</span>
        </button>
      ) : null}
    </div>,
    document.body
  );
}
