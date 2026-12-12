"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Loader2, ShieldAlert } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import styles from "./AdminLiquidGlass.module.css";

export interface GlassConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  tone?: "warning" | "danger";
  confirmLabel?: string;
  cancelLabel?: string;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  defaultReason?: string;
  confirmKeyword?: string;
  extraContent?: ReactNode;
  submitting?: boolean;
  onConfirm: (reason: string) => void | Promise<void>;
}

export function GlassConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  tone = "warning",
  confirmLabel = "确认执行",
  cancelLabel = "取消",
  requireReason = false,
  reasonLabel = "操作原因（写入审计日志）",
  reasonPlaceholder = "请输入清晰的操作说明",
  defaultReason = "",
  confirmKeyword,
  extraContent,
  submitting = false,
  onConfirm,
}: GlassConfirmDialogProps) {
  const [reason, setReason] = useState(defaultReason);
  const [keywordInput, setKeywordInput] = useState("");

  useEffect(() => {
    if (open) {
      setReason(defaultReason);
      setKeywordInput("");
    }
  }, [open, defaultReason]);

  const reasonOk = !requireReason || reason.trim().length >= 2;
  const keywordOk = !confirmKeyword || keywordInput.trim() === confirmKeyword;
  const canSubmit = !submitting && reasonOk && keywordOk;

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className={cn("sm:max-w-[460px] p-6", styles.confirmDialog)}>
        <DialogHeader className="space-y-2 text-left">
          <div className="flex items-center gap-2.5">
            <div
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
                tone === "danger"
                  ? "border-rose-200 bg-rose-50 text-rose-600"
                  : "border-amber-200 bg-amber-50 text-amber-600"
              )}
            >
              {tone === "danger" ? <ShieldAlert className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
            </div>
            <DialogTitle className="text-base font-semibold text-slate-900">{title}</DialogTitle>
          </div>
          <DialogDescription className="text-sm leading-6 text-slate-600">{description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          {extraContent}
          {requireReason && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">{reasonLabel}</label>
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={reasonPlaceholder}
                disabled={submitting}
                className="rounded-xl border-slate-200 bg-white/90 text-sm"
              />
            </div>
          )}
          {confirmKeyword && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                请输入 <span className="font-mono font-semibold text-rose-600">{confirmKeyword}</span> 以确认
              </label>
              <Input
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                placeholder={confirmKeyword}
                disabled={submitting}
                className="rounded-xl border-slate-200 bg-white/90 font-mono text-sm"
              />
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
            className="rounded-xl border-slate-200 bg-white/80"
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            disabled={!canSubmit}
            onClick={() => void onConfirm(reason.trim())}
            className={cn(
              "rounded-xl text-white",
              tone === "danger" ? "bg-rose-600 hover:bg-rose-700" : "bg-[#3f63dc] hover:bg-[#3152c4]"
            )}
          >
            {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
