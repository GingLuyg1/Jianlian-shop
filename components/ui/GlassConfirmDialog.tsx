"use client";

import { AlertTriangle, LogOut } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface GlassConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "default" | "destructive";
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
}

export function GlassConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "确认",
  cancelLabel = "取消",
  variant = "default",
  loading = false,
  onConfirm,
}: GlassConfirmDialogProps) {
  const isDestructive = variant === "destructive";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName="z-[110] bg-[#1C140E]/45 backdrop-blur-[6px]"
        className="z-[111] w-[calc(100%-28px)] max-w-[420px] rounded-[26px] border border-white/85 bg-[#FDFBF7]/95 p-6 shadow-[0_32px_90px_-24px_rgba(32,20,10,0.34),inset_0_1px_0_rgba(255,255,255,0.96)] backdrop-blur-2xl sm:rounded-[26px]"
      >
        <DialogHeader className="flex-row items-start gap-3.5 space-y-0 pr-6 text-left">
          <div
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-white shadow-sm",
              isDestructive
                ? "bg-gradient-to-br from-rose-500 to-red-600"
                : "bg-gradient-to-br from-[#F08236] to-[#C85016]"
            )}
          >
            {isDestructive ? <AlertTriangle className="h-5 w-5" /> : <LogOut className="h-5 w-5" />}
          </div>
          <div className="min-w-0 space-y-1.5">
            <DialogTitle className="text-[17px] font-bold tracking-tight text-[#1F1711]">
              {title}
            </DialogTitle>
            <DialogDescription className="text-[13px] leading-5 text-[#756456]">
              {description}
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => onOpenChange(false)}
            className="h-9 rounded-full border-[#241B15]/15 bg-white/90 px-4 text-xs font-semibold text-[#3C2F25] hover:bg-white"
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={loading}
            onClick={() => void onConfirm()}
            className={cn(
              "h-9 rounded-full px-4 text-xs font-semibold text-white shadow-xs transition hover:brightness-105",
              isDestructive
                ? "bg-gradient-to-b from-rose-500 to-red-600"
                : "bg-gradient-to-b from-[#EC7A30] to-[#CF5A19]"
            )}
          >
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
