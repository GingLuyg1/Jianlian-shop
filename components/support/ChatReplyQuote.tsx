"use client";

import { Reply, X } from "lucide-react";

import type { TicketMessageReplyQuote } from "@/lib/tickets/types";
import { cn } from "@/lib/utils";

/**
 * 聊天气泡内的「引用回复」卡片：
 * - 点击可平滑滚动并高亮定位到原消息
 * - 区分“己方橙色渐变气泡”和“对方浅色气泡”两套高对比度样式
 */
export function ChatMessageReplyBubble({
  replyTo,
  isSelfBubble,
  isOriginalRecalled = false,
  onJumpToMessage,
  compact = false,
}: {
  replyTo: TicketMessageReplyQuote;
  isSelfBubble: boolean;
  isOriginalRecalled?: boolean;
  onJumpToMessage?: (messageId: string) => void;
  compact?: boolean;
}) {
  const displaySender =
    replyTo.sender === "support"
      ? replyTo.senderName || "Jianlian 官方客服"
      : replyTo.senderName || "客户";

  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onJumpToMessage?.(replyTo.messageId);
      }}
      title="点击定位原消息"
      className={cn(
        "group/quote mb-2 flex w-full flex-col items-start rounded-xl border-l-[3px] text-left transition-colors",
        compact ? "px-2.5 py-1.5 text-[11px]" : "px-3 py-1.5 text-xs",
        isSelfBubble
          ? "border-white/85 bg-black/15 text-white/95 hover:bg-black/22"
          : "border-[#df7334] bg-[#fff5eb]/90 text-slate-700 hover:bg-[#ffedd9]/90"
      )}
    >
      <span
        className={cn(
          "flex items-center gap-1 font-semibold leading-4",
          compact ? "text-[10px]" : "text-[11px]",
          isSelfBubble ? "text-orange-100" : "text-[#c2410c]"
        )}
      >
        <Reply className="h-3 w-3 shrink-0" />
        <span className="max-w-[180px] truncate">{displaySender}</span>
      </span>
      <span
        className={cn(
          "mt-0.5 line-clamp-2 w-full break-words leading-4",
          isOriginalRecalled
            ? isSelfBubble
              ? "italic text-white/70"
              : "italic text-slate-400"
            : isSelfBubble
              ? "text-white/90"
              : "text-slate-600"
        )}
      >
        {isOriginalRecalled ? "原消息已撤回" : replyTo.excerpt}
      </span>
    </button>
  );
}

/**
 * 输入框正上方的「正在回复」引用预览条（带取消按钮）。
 */
export function ChatComposerReplyBar({
  replyTarget,
  onCancel,
  compact = false,
  className,
}: {
  replyTarget: TicketMessageReplyQuote;
  onCancel: () => void;
  compact?: boolean;
  className?: string;
}) {
  const displaySender =
    replyTarget.sender === "support"
      ? replyTarget.senderName || "Jianlian 官方客服"
      : replyTarget.senderName || "客户";

  return (
    <div
      data-testid="chat-composer-reply-bar"
      className={cn(
        "flex items-center justify-between gap-2 rounded-xl border border-orange-200/85 border-l-[3px] border-l-[#df7334] bg-[#fff7ee]/95 shadow-2xs animate-in fade-in slide-in-from-bottom-1 duration-150",
        compact ? "mb-2 px-2.5 py-1.5" : "mb-2.5 px-3 py-2",
        className
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#c2410c]">
          <Reply className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">回复 {displaySender}</span>
        </div>
        <p className="mt-0.5 truncate text-xs text-slate-600">{replyTarget.excerpt}</p>
      </div>
      <button
        type="button"
        onClick={onCancel}
        aria-label="取消引用回复"
        title="取消回复 (Esc)"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-orange-100/80 hover:text-slate-700"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/**
 * 聊天消息气泡旁的轻量悬停「回复」按钮。
 */
export function ChatQuickReplyButton({
  onClick,
  compact = false,
}: {
  onClick: () => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      aria-label="回复此消息"
      title="回复此消息"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full border border-orange-200/80 bg-white/95 text-slate-500 opacity-0 shadow-xs transition-all duration-150 hover:border-orange-300 hover:bg-orange-50 hover:text-[#c2410c] focus:opacity-100 group-hover/msg:opacity-100",
        compact ? "h-6 w-6" : "h-7 w-7"
      )}
    >
      <Reply className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />
    </button>
  );
}
