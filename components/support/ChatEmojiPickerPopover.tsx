"use client";

import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { ImagePlus, Loader2, RefreshCw, Smile, Sparkles, Star, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";

import { CHAT_EMOJI_CATEGORIES, CHAT_KAOMOJI_PRESETS } from "@/lib/tickets/emoji-presets";
import { compressTicketImageFile } from "@/lib/tickets/client-image-compress";
import { cn } from "@/lib/utils";

export type StickerItem = {
  id: string;
  fileName: string;
  mimeType: string;
  createdAt: string;
  previewUrl: string;
};

type PickerTab = "emoji" | "kaomoji" | "stickers";

const CLIENT_STICKERS_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedAdminStickers: StickerItem[] | null = null;
let cachedAdminStickersAt = 0;

function writeClientStickersCache(items: StickerItem[]) {
  cachedAdminStickers = items;
  cachedAdminStickersAt = Date.now();
}

export function ChatEmojiPickerPopover({
  onSelectText,
  allowCustomStickers = false,
  onSendSticker,
  onSendStickerFile,
  align = "left",
  triggerClassName,
  triggerLabel,
  buttonTitle = "插入表情",
}: {
  onSelectText: (text: string) => void;
  allowCustomStickers?: boolean;
  onSendSticker?: (dataUrl: string) => Promise<void> | void;
  onSendStickerFile?: (sticker: StickerItem) => Promise<void> | void;
  align?: "left" | "right";
  triggerClassName?: string;
  triggerLabel?: string;
  buttonTitle?: string;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<PickerTab>("emoji");
  const [stickers, setStickers] = useState<StickerItem[]>(() =>
    allowCustomStickers && cachedAdminStickers ? cachedAdminStickers : []
  );
  const [loadingStickers, setLoadingStickers] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sendingStickerId, setSendingStickerId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadStickers = useCallback(async (force = false) => {
    if (!allowCustomStickers) return;
    if (
      !force &&
      cachedAdminStickers &&
      Date.now() - cachedAdminStickersAt < CLIENT_STICKERS_CACHE_TTL_MS
    ) {
      setStickers(cachedAdminStickers);
      return;
    }
    setLoadingStickers(true);
    try {
      const url = force ? "/api/admin/tickets/stickers?refresh=1" : "/api/admin/tickets/stickers";
      const res = await fetch(url, force ? { cache: "no-store" } : undefined);
      const data = (await res.json().catch(() => ({}))) as { stickers?: StickerItem[]; error?: string };
      if (!res.ok) {
        toast.error(data.error || `读取收藏表情包失败（HTTP ${res.status}）`);
        return;
      }
      const list = Array.isArray(data.stickers) ? data.stickers : [];
      writeClientStickersCache(list);
      setStickers(list);
    } catch (err) {
      toast.error(err instanceof Error ? `读取表情包失败：${err.message}` : "读取表情包失败，请重试");
    } finally {
      setLoadingStickers(false);
    }
  }, [allowCustomStickers]);

  useEffect(() => {
    if (open && allowCustomStickers && tab === "stickers") {
      void loadStickers();
    }
  }, [open, allowCustomStickers, tab, loadStickers]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const uploadStickerFile = useCallback(
    async (file: File) => {
      if (!allowCustomStickers) return;
      if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
        toast.error("收藏表情包仅支持 PNG / JPG / WebP 格式图片");
        return;
      }
      setUploading(true);
      try {
        const compressed = await compressTicketImageFile(file);
        const res = await fetch("/api/admin/tickets/stickers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dataUrl: compressed.dataUrl }),
        });
        const data = (await res.json().catch(() => ({}))) as { sticker?: StickerItem; error?: string };
        if (!res.ok || !data.sticker) {
          toast.error(data.error || `收藏失败（HTTP ${res.status}）`);
          return;
        }
        setStickers((prev) => {
          const next = [data.sticker!, ...prev.filter((item) => item.id !== data.sticker!.id)];
          writeClientStickersCache(next);
          return next;
        });
        toast.success("已添加到我的收藏表情包");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "上传表情包失败，请重试");
      } finally {
        setUploading(false);
      }
    },
    [allowCustomStickers]
  );

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    if (!allowCustomStickers || tab !== "stickers") return;
    const items = Array.from(event.clipboardData?.items ?? []);
    const imageItem = items.find((item) => item.type.startsWith("image/"));
    if (!imageItem) return;
    const file = imageItem.getAsFile();
    if (!file) return;
    event.preventDefault();
    event.stopPropagation();
    void uploadStickerFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!allowCustomStickers || tab !== "stickers") return;
    event.preventDefault();
    setDragActive(false);
    const file = Array.from(event.dataTransfer?.files ?? []).find((f) => f.type.startsWith("image/"));
    if (file) void uploadStickerFile(file);
  };

  const handleSendSticker = async (sticker: StickerItem) => {
    if (onSendStickerFile) {
      setSendingStickerId(sticker.id);
      try {
        await onSendStickerFile(sticker);
        setOpen(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "发送表情包失败，请重试");
      } finally {
        setSendingStickerId(null);
      }
      return;
    }
    if (!onSendSticker) return;
    setSendingStickerId(sticker.id);
    try {
      const res = await fetch(sticker.previewUrl, { cache: "force-cache" });
      if (!res.ok) {
        toast.error(`读取表情图片失败（HTTP ${res.status}）`);
        return;
      }
      const blob = await res.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("读取表情包内容失败"));
        reader.readAsDataURL(blob);
      });
      await onSendSticker(dataUrl);
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "发送表情包失败，请重试");
    } finally {
      setSendingStickerId(null);
    }
  };

  const handleDeleteSticker = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/admin/tickets/stickers?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok) {
        toast.error(data.error || `删除失败（HTTP ${res.status}）`);
        return;
      }
      setStickers((prev) => {
        const next = prev.filter((item) => item.id !== id);
        writeClientStickersCache(next);
        return next;
      });
      toast.success("已移除该收藏表情包");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除表情包失败，请重试");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div ref={rootRef} className="relative inline-flex" onPaste={handlePaste}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title={buttonTitle}
        aria-expanded={open}
        className={cn(
          "inline-flex items-center justify-center gap-1 rounded-xl text-slate-500 transition hover:bg-orange-100/70 hover:text-primary",
          triggerLabel ? "px-2 py-1 text-xs font-semibold" : "h-8 w-8",
          open && "bg-orange-100/80 text-primary",
          triggerClassName
        )}
      >
        <Smile className="h-4 w-4 shrink-0" />
        {triggerLabel ? <span>{triggerLabel}</span> : null}
      </button>

      {open ? (
        <div
          onDragOver={(e) => {
            if (allowCustomStickers && tab === "stickers") {
              e.preventDefault();
              setDragActive(true);
            }
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={cn(
            "absolute bottom-full z-50 mb-2 w-[288px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-orange-200/90 bg-white shadow-[0_18px_42px_-14px_rgba(67,38,16,0.28)] sm:w-[316px]",
            align === "right" ? "right-0" : "left-0"
          )}
        >
          {/* Header Tabs */}
          <div className="flex items-center justify-between border-b border-orange-100/80 bg-[#fffaf4] px-2 py-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTab("emoji")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition",
                  tab === "emoji" ? "bg-white text-orange-700 shadow-2xs ring-1 ring-orange-200/70" : "text-slate-500 hover:text-slate-800"
                )}
              >
                <Smile className="h-3.5 w-3.5" />
                表情
              </button>
              <button
                type="button"
                onClick={() => setTab("kaomoji")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition",
                  tab === "kaomoji" ? "bg-white text-orange-700 shadow-2xs ring-1 ring-orange-200/70" : "text-slate-500 hover:text-slate-800"
                )}
              >
                <Sparkles className="h-3.5 w-3.5" />
                颜文字
              </button>
              {allowCustomStickers ? (
                <button
                  type="button"
                  onClick={() => setTab("stickers")}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition",
                    tab === "stickers" ? "bg-white text-orange-700 shadow-2xs ring-1 ring-orange-200/70" : "text-slate-500 hover:text-slate-800"
                  )}
                >
                  <Star className="h-3.5 w-3.5" />
                  收藏表情
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="关闭表情面板"
              className="rounded-lg p-1 text-slate-400 hover:bg-orange-100/60 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Content */}
          <div className="max-h-[240px] overflow-y-auto p-2.5">
            {tab === "emoji" ? (
              <div className="space-y-2.5">
                {CHAT_EMOJI_CATEGORIES.map((group) => (
                  <div key={group.id}>
                    <div className="mb-1 px-1 text-[10.5px] font-semibold text-slate-400">
                      {group.label}
                    </div>
                    <div className="grid grid-cols-8 gap-1">
                      {group.emojis.map((emoji, idx) => (
                        <button
                          key={`${group.id}-${idx}`}
                          type="button"
                          onClick={() => onSelectText(emoji)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-lg transition hover:scale-110 hover:bg-orange-50 active:scale-95"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : tab === "kaomoji" ? (
              <div className="grid grid-cols-2 gap-1.5">
                {CHAT_KAOMOJI_PRESETS.map((kao) => (
                  <button
                    key={kao}
                    type="button"
                    onClick={() => onSelectText(kao)}
                    className="rounded-lg border border-orange-100/80 bg-[#fffcf8] px-2 py-2 text-center text-xs font-medium text-slate-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
                  >
                    {kao}
                  </button>
                ))}
              </div>
            ) : (
              <div className={cn("space-y-2.5", dragActive && "rounded-xl bg-orange-50/70 ring-2 ring-dashed ring-orange-400 p-1")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    点击即纯图发出 · 支持 Ctrl+V 粘贴 / 拖拽
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={loadingStickers}
                      onClick={() => void loadStickers(true)}
                      title="刷新收藏表情列表"
                      aria-label="刷新收藏表情列表"
                      className="flex h-6 w-6 items-center justify-center rounded-lg border border-orange-200/80 bg-white text-slate-500 transition hover:bg-orange-50 hover:text-orange-700 disabled:opacity-50"
                    >
                      <RefreshCw className={cn("h-3 w-3", loadingStickers && "animate-spin")} />
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void uploadStickerFile(file);
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-orange-700 disabled:opacity-60"
                    >
                      {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
                      收藏新图
                    </button>
                  </div>
                </div>

                {loadingStickers ? (
                  <div className="flex h-24 items-center justify-center gap-2 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin text-orange-500" />
                    加载收藏表情包...
                  </div>
                ) : stickers.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex h-28 w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-orange-200 bg-[#fffaf5] text-xs text-slate-500 transition hover:border-orange-400 hover:bg-orange-50/60"
                  >
                    <ImagePlus className="h-5 w-5 text-orange-500" />
                    <span className="font-medium text-slate-700">还没有收藏表情包</span>
                    <span className="text-[10.5px] text-slate-400">点此上传或 Ctrl+V 粘贴 PNG / JPG / WebP</span>
                  </button>
                ) : (
                  <div className="grid grid-cols-4 gap-2">
                    {stickers.map((stk) => (
                      <div key={stk.id} className="group relative aspect-square overflow-hidden rounded-xl border border-orange-100 bg-[#fffcf8]">
                        <button
                          type="button"
                          disabled={Boolean(sendingStickerId)}
                          onClick={() => void handleSendSticker(stk)}
                          title="点击立即发给客户"
                          className="flex h-full w-full items-center justify-center p-1 transition hover:scale-105 hover:bg-orange-50/60 disabled:opacity-50"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={stk.previewUrl} alt="收藏表情" className="h-full w-full object-contain" />
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === stk.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteSticker(stk.id);
                          }}
                          title="删除该收藏表情"
                          className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/65 text-white opacity-0 transition group-hover:opacity-100 hover:bg-rose-600"
                        >
                          {deletingId === stk.id ? (
                            <Loader2 className="h-2.5 w-2.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-2.5 w-2.5" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
