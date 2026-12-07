"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Copy, Trash2, Undo2 } from "lucide-react";

export interface ChatContextMenuState {
  x: number;
  y: number;
  ticketId: string;
  messageId: string;
  content: string;
  canRecall: boolean;
  canDelete: boolean;
  recalled?: boolean;
}

interface ChatMessageContextMenuProps {
  menu: ChatContextMenuState | null;
  busy?: boolean;
  onClose: () => void;
  onCopy?: (content: string) => void;
  onRecall?: (ticketId: string, messageId: string) => void;
  onDelete?: (ticketId: string, messageId: string) => void;
}

/**
 * 统一聊天消息右键菜单（参考 Telegram / 微信 / Chatwoot 上下文菜单交互）：
 * - 自动贴合视口边界防裁切
 * - 点击外部、滚轮滚动或按 Esc 自动关闭
 * - 统一提供「复制内容」「撤回消息」「删除消息」
 */
export default function ChatMessageContextMenu({
  menu,
  busy = false,
  onClose,
  onCopy,
  onRecall,
  onDelete,
}: ChatMessageContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!menu || typeof window === "undefined") return;
    const width = menuRef.current?.offsetWidth || 164;
    const height = menuRef.current?.offsetHeight || 136;
    const left = Math.max(8, Math.min(menu.x, window.innerWidth - width - 8));
    const top = Math.max(8, Math.min(menu.y, window.innerHeight - height - 8));
    setPos({ left, top });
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
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const showCopy = Boolean(!menu.recalled && menu.content.trim() && onCopy);
  const showRecall = Boolean(menu.canRecall && !menu.recalled && onRecall);
  const showDelete = Boolean(menu.canDelete && onDelete);

  if (!showCopy && !showRecall && !showDelete) return null;

  return (
    <div
      ref={menuRef}
      role="menu"
      data-testid="chat-message-context-menu"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      onContextMenu={(event) => event.preventDefault()}
      className="fixed z-[130] min-w-[152px] overflow-hidden rounded-2xl border border-orange-200/85 bg-white/95 p-1.5 text-xs shadow-[0_18px_42px_-12px_rgba(124,62,22,0.28),0_4px_14px_-4px_rgba(15,23,42,0.1)] backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150"
    >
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
    </div>
  );
}
