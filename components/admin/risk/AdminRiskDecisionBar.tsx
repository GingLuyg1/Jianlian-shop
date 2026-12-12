"use client";

import { useState } from "react";
import { CheckCircle2, Eye, ShieldCheck, XCircle } from "lucide-react";
import { toast } from "sonner";

import { GlassCard, GlassConfirmDialog, GlassPill } from "@/components/admin/glass";
import { Button } from "@/components/ui/button";

interface AdminRiskDecisionBarProps {
  eventId: string;
  riskLevel: string;
  currentStatus: string;
  onUpdated: () => void | Promise<void>;
}

type RiskAction = "approve" | "reject" | "monitor" | "release";

const RISK_ACTION_META: Record<
  RiskAction,
  {
    label: string;
    title: string;
    description: string;
    tone: "warning" | "danger";
  }
> = {
  approve: {
    label: "审核通过",
    title: "确认审核通过该风险事件",
    description: "通过后风险事件将标记为已通过（approved），并记录审核决定与审计日志。",
    tone: "warning",
  },
  reject: {
    label: "拒绝并拦截",
    title: "确认拒绝该风险事件",
    description: "拒绝后事件将标记为已拒绝（rejected），请填写明确的风控依据。",
    tone: "danger",
  },
  monitor: {
    label: "标记观察",
    title: "确认将事件标记为持续观察",
    description: "标记观察后事件保持跟进状态（monitoring），便于后续复核。",
    tone: "warning",
  },
  release: {
    label: "解除风险",
    title: "确认解除该风险事件",
    description: "解除后事件将归档为已处理（resolved），请确认核查无异常。",
    tone: "warning",
  },
};

export default function AdminRiskDecisionBar({
  eventId,
  riskLevel,
  currentStatus,
  onUpdated,
}: AdminRiskDecisionBarProps) {
  const [selectedAction, setSelectedAction] = useState<RiskAction | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isHighRisk = ["high", "critical"].includes(String(riskLevel ?? "").toLowerCase());

  async function handleConfirm(reason: string) {
    if (!selectedAction) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/risk/${eventId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: selectedAction,
          reason,
          confirmHighRisk: isHighRisk,
        }),
      });
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        throw new Error(payload?.error ?? "风控审核提交失败");
      }
      toast.success(`已完成「${RISK_ACTION_META[selectedAction].label}」并记录审计日志`);
      setSelectedAction(null);
      await onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "风控审核提交失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <GlassCard className="flex flex-wrap items-center justify-between gap-3" padding="sm">
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span className="font-semibold text-slate-900">风控审核处置</span>
        <GlassPill tone={isHighRisk ? "danger" : "info"}>
          {isHighRisk ? "高风险事件 · 需二次确认" : `当前状态：${currentStatus}`}
        </GlassPill>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => setSelectedAction("approve")}
          className="rounded-xl bg-emerald-600 text-xs text-white hover:bg-emerald-700"
        >
          <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
          通过
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setSelectedAction("monitor")}
          className="rounded-xl border-amber-300 bg-amber-50/80 text-xs text-amber-800 hover:bg-amber-100"
        >
          <Eye className="mr-1.5 h-3.5 w-3.5" />
          观察
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setSelectedAction("release")}
          className="rounded-xl border-blue-200 bg-blue-50/80 text-xs text-blue-700 hover:bg-blue-100"
        >
          <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
          解除
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setSelectedAction("reject")}
          className="rounded-xl border-rose-300 bg-rose-50/80 text-xs text-rose-700 hover:bg-rose-100"
        >
          <XCircle className="mr-1.5 h-3.5 w-3.5" />
          拒绝
        </Button>
      </div>

      <GlassConfirmDialog
        open={Boolean(selectedAction)}
        onOpenChange={(open) => !open && setSelectedAction(null)}
        title={selectedAction ? RISK_ACTION_META[selectedAction].title : ""}
        description={selectedAction ? RISK_ACTION_META[selectedAction].description : ""}
        tone={selectedAction ? RISK_ACTION_META[selectedAction].tone : "warning"}
        confirmLabel={selectedAction ? `确认${RISK_ACTION_META[selectedAction].label}` : "确认"}
        requireReason
        submitting={submitting}
        onConfirm={handleConfirm}
      />
    </GlassCard>
  );
}
