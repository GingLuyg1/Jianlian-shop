"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock, Headphones, Loader2, RefreshCw, Sparkles, AlertTriangle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";

type MuseBoostStatusPayload = {
  supported?: boolean;
  liveChecked?: boolean;
  inviteCode?: string | null;
  quantity?: number;
  tokenAmountLabel?: string;
  stage?: "completed" | "processing" | "queued" | "failed";
  stageLabel?: string;
  detailNote?: string;
  stepIndex?: 1 | 2 | 3;
  updatedAt?: string;
};

const STEPS = [
  { index: 1, label: "已提交队列" },
  { index: 2, label: "自动助力中" },
  { index: 3, label: "助力已完成" },
] as const;

export function isMuseBoostOrderProductName(name?: string | null): boolean {
  const text = String(name ?? "").toLowerCase();
  return text.includes("muse") && (text.includes("邀请码") || text.includes("助力") || text.includes("boost"));
}

export function MuseBoostStatusCard({
  orderNo,
  className,
}: {
  orderNo: string;
  className?: string;
}) {
  const [data, setData] = useState<MuseBoostStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadStatus = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderNo)}/xingxuan-status`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const body = (await res.json().catch(() => null)) as MuseBoostStatusPayload | null;
      if (body && body.supported) {
        setData(body);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [orderNo]);

  useEffect(() => {
    void loadStatus(false);
  }, [loadStatus]);

  if (loading && !data) {
    return (
      <div className={cn("flex items-center gap-2 rounded-xl border border-blue-200/70 bg-blue-50/50 px-3.5 py-3 text-xs text-blue-700", className)}>
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        <span>正在同步 Muse 邀请码实时助力状态…</span>
      </div>
    );
  }

  if (!data?.supported) return null;

  const isCompleted = data.stage === "completed";
  const isFailed = data.stage === "failed";
  const currentStep = data.stepIndex ?? 1;

  return (
    <div
      className={cn(
        "rounded-2xl border p-3.5 shadow-sm transition-all",
        isCompleted
          ? "border-emerald-200/80 bg-gradient-to-br from-emerald-50/85 via-white to-teal-50/50"
          : isFailed
            ? "border-rose-200/80 bg-gradient-to-br from-rose-50/80 via-white to-amber-50/40"
            : "border-blue-200/80 bg-gradient-to-br from-blue-50/80 via-white to-sky-50/45",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "inline-flex h-7 w-7 items-center justify-center rounded-xl",
              isCompleted
                ? "bg-emerald-100 text-emerald-700"
                : isFailed
                  ? "bg-rose-100 text-rose-700"
                  : "bg-blue-100 text-blue-700"
            )}
          >
            {isCompleted ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : isFailed ? (
              <AlertTriangle className="h-4 w-4" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
          </span>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-slate-900">Muse 邀请码助力实时状态</span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                  isCompleted
                    ? "bg-emerald-100 text-emerald-700"
                    : isFailed
                      ? "bg-rose-100 text-rose-700"
                      : "bg-blue-100 text-blue-700"
                )}
              >
                {data.stageLabel || "处理中"}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500">
              {data.inviteCode ? (
                <span>
                  邀请码：<strong className="font-mono text-slate-800">{data.inviteCode}</strong>
                </span>
              ) : null}
              {data.tokenAmountLabel ? (
                <span>
                  额度：<strong className="text-slate-800">{data.tokenAmountLabel}</strong>
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={refreshing}
          onClick={() => void loadStatus(true)}
          className="h-7 rounded-lg border-slate-200/80 bg-white/85 px-2.5 text-[11px] font-medium text-slate-700 hover:bg-white"
        >
          <RefreshCw className={cn("mr-1 h-3 w-3", refreshing && "animate-spin")} />
          {refreshing ? "查询中…" : "刷新状态"}
        </Button>
      </div>

      {!isFailed ? (
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {STEPS.map((step) => {
            const done = currentStep >= step.index;
            const active = currentStep === step.index && !isCompleted;
            return (
              <div
                key={step.index}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors",
                  done
                    ? isCompleted
                      ? "border-emerald-200/80 bg-emerald-50/80 text-emerald-800"
                      : "border-blue-200/80 bg-blue-50/80 text-blue-800"
                    : "border-slate-200/60 bg-white/60 text-slate-400"
                )}
              >
                <span
                  className={cn(
                    "flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                    done
                      ? isCompleted
                        ? "bg-emerald-600 text-white"
                        : "bg-blue-600 text-white"
                      : "bg-slate-200 text-slate-500",
                    active && "animate-pulse"
                  )}
                >
                  {step.index}
                </span>
                <span className="truncate">{step.label}</span>
              </div>
            );
          })}
        </div>
      ) : null}

      {data.detailNote ? (
        <p className="mt-2.5 text-xs leading-5 text-slate-600">{data.detailNote}</p>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3 w-3" />
          {data.updatedAt
            ? `更新于 ${new Date(data.updatedAt).toLocaleString("zh-CN", { hour12: false })}`
            : "已同步"}
        </span>
        {isFailed ? (
          <button
            type="button"
            onClick={() => openPublicSupport()}
            className="inline-flex items-center gap-1 font-medium text-orange-600 hover:text-orange-700 hover:underline"
          >
            <Headphones className="h-3 w-3" />
            联系在线客服处理
          </button>
        ) : null}
      </div>
    </div>
  );
}
