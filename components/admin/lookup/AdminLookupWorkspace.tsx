"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  Copy,
  CreditCard,
  Loader2,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  User,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import {
  GlassCard,
  GlassConfirmDialog,
  GlassPill,
  GlassSegmentedTabs,
  type GlassPillTone,
} from "@/components/admin/glass";
import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { statusLabel } from "@/lib/admin/display-labels";
import { classifyLookupQuery } from "@/lib/admin/lookup-classifier.mjs";
import { getPaymentChannelLabel } from "@/lib/payments/admin-payment-types";
import type {
  AdminLookupPayload,
  LookupCandidate,
  LookupOrderDetail,
  LookupRechargeDetail,
} from "@/lib/admin/lookup-service";
import { cn } from "@/lib/utils";

function formatTime(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("zh-CN", { hour12: false });
}

function formatMoney(amount: number | null | undefined, currency = "CNY") {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return "—";
  return `${currency === "CNY" ? "¥" : `${currency} `}${amount.toFixed(2)}`;
}

function statusTone(status: string | null | undefined): GlassPillTone {
  const s = String(status ?? "").trim().toLowerCase();
  if (["paid", "completed", "delivered", "success", "matched", "credited", "approved", "active"].includes(s)) {
    return "success";
  }
  if (["pending", "pending_payment", "processing", "reviewing", "submitted", "partial", "manual_review"].includes(s)) {
    return "warning";
  }
  if (["failed", "mismatched", "query_failed", "rejected", "blocked", "suspended", "high"].includes(s)) {
    return "danger";
  }
  if (["refunded", "cancelled", "expired"].includes(s)) {
    return "neutral";
  }
  return "info";
}

type ConfirmActionState =
  | null
  | {
      type: "expire_unpaid" | "mark_failed" | "refund_order" | "recharge_approve" | "recharge_reject";
      title: string;
      description: string;
      tone: "warning" | "danger";
      confirmLabel: string;
      requireReason: boolean;
      defaultReason?: string;
    };

export default function AdminLookupWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlQ = searchParams.get("q") ?? "";
  const urlKind = searchParams.get("kind") as "order" | "recharge" | null;
  const urlId = searchParams.get("id") ?? "";

  const [inputValue, setInputValue] = useState(urlQ);
  const [payload, setPayload] = useState<AdminLookupPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "payments" | "timeline">("overview");
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  // Confirm modal state
  const [confirmState, setConfirmState] = useState<ConfirmActionState>(null);
  const [refundAmountInput, setRefundAmountInput] = useState("");

  // Manual deliver modal state
  const [deliverTarget, setDeliverTarget] = useState<{
    orderId: string;
    itemId: string;
    productName: string;
  } | null>(null);
  const [deliverContent, setDeliverContent] = useState("");
  const [deliverNote, setDeliverNote] = useState("");

  const liveClassification = useMemo(() => classifyLookupQuery(inputValue), [inputValue]);

  const fetchLookup = useCallback(
    async (params: { q?: string; kind?: "order" | "recharge" | null; id?: string | null }) => {
      const q = (params.q ?? "").trim();
      const id = (params.id ?? "").trim();
      const kind = params.kind ?? null;
      if (!q && !id) {
        setPayload(null);
        setError(null);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const sp = new URLSearchParams();
        if (q) sp.set("q", q);
        if (kind) sp.set("kind", kind);
        if (id) sp.set("id", id);

        const res = await fetch(`/api/admin/lookup?${sp.toString()}`, { cache: "no-store" });
        const data = (await res.json().catch(() => null)) as (AdminLookupPayload & { error?: string }) | null;
        if (!res.ok || !data) {
          throw new Error(data?.error ?? "查单请求失败");
        }
        setPayload(data);
        if (data.selected?.kind === "order") {
          setRefundAmountInput(
            data.selected.refundableCap > 0 ? data.selected.refundableCap.toFixed(2) : ""
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "查单失败，请稍后重试");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    setInputValue(urlQ);
    if (urlQ || (urlKind && urlId)) {
      void fetchLookup({ q: urlQ, kind: urlKind, id: urlId });
    }
  }, [urlQ, urlKind, urlId, fetchLookup]);

  const pushQueryUrl = useCallback(
    (next: { q?: string; kind?: "order" | "recharge" | null; id?: string | null }) => {
      const sp = new URLSearchParams();
      if (next.q?.trim()) sp.set("q", next.q.trim());
      if (next.kind) sp.set("kind", next.kind);
      if (next.id) sp.set("id", next.id);
      const qs = sp.toString();
      router.replace(qs ? `/admin/lookup?${qs}` : "/admin/lookup");
    },
    [router]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (trimmed.length < 2) {
      toast.error("请输入至少 2 个字符（如 JL… / RC… / PS… / 邮箱 / 渠道单号）");
      return;
    }
    setActiveTab("overview");
    pushQueryUrl({ q: trimmed });
  };

  const selectCandidate = (candidate: LookupCandidate) => {
    setActiveTab("overview");
    pushQueryUrl({ q: inputValue.trim() || candidate.businessNo, kind: candidate.kind, id: candidate.id });
  };

  const selectById = (kind: "order" | "recharge", id: string, label: string) => {
    setActiveTab("overview");
    setInputValue(label);
    pushQueryUrl({ q: label, kind, id });
  };

  const refreshCurrent = useCallback(async () => {
    if (!payload?.selected) {
      await fetchLookup({ q: inputValue.trim() });
      return;
    }
    await fetchLookup({
      q: inputValue.trim() || (payload.selected.kind === "order" ? payload.selected.orderNo : payload.selected.rechargeNo),
      kind: payload.selected.kind,
      id: payload.selected.id,
    });
  }, [payload, inputValue, fetchLookup]);

  const copyText = (value: string, label: string) => {
    void navigator.clipboard?.writeText(value);
    toast.success(`已复制${label}`);
  };

  // In-place actions reusing canonical admin endpoints
  const handleRetryAutoDelivery = async (orderId: string) => {
    setActionBusy("retry_auto_delivery");
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry_auto_delivery" }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
      if (!res.ok) throw new Error(data?.error ?? "重试自动发货失败");
      toast.success(data?.message ?? "已触发自动发货重试");
      await refreshCurrent();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "重试自动发货失败");
    } finally {
      setActionBusy(null);
    }
  };

  const handleRecheckReconciliation = async (reconciliationId: string) => {
    setActionBusy(`recheck:${reconciliationId}`);
    try {
      const res = await fetch(`/api/admin/payments/reconciliations/${reconciliationId}/recheck`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error ?? "对账重查失败");
      toast.success("已重新查询上游渠道状态");
      await refreshCurrent();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "对账重查失败");
    } finally {
      setActionBusy(null);
    }
  };

  const handleConfirmAction = async (reason: string) => {
    if (!confirmState || !payload?.selected) return;
    setActionBusy(confirmState.type);
    try {
      if (confirmState.type === "expire_unpaid" && payload.selected.kind === "order") {
        const res = await fetch(`/api/admin/orders/${payload.selected.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "expire_unpaid_order", note: reason || undefined }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) throw new Error(data?.error ?? "关闭未支付订单失败");
        toast.success("未支付订单已关闭并释放预占库存");
      } else if (confirmState.type === "mark_failed" && payload.selected.kind === "order") {
        const res = await fetch(`/api/admin/orders/${payload.selected.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "mark_failed", note: reason }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) throw new Error(data?.error ?? "标记交付失败未成功");
        toast.success("已标记订单交付失败并记录原因");
      } else if (confirmState.type === "refund_order" && payload.selected.kind === "order") {
        const parsedAmt = refundAmountInput.trim() ? Number(refundAmountInput.trim()) : null;
        const res = await fetch(`/api/admin/orders/${payload.selected.id}/refund`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ amount: parsedAmt, reason }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) throw new Error(data?.error ?? "退款执行失败");
        toast.success("订单退款已退回客户余额");
      } else if (
        (confirmState.type === "recharge_approve" || confirmState.type === "recharge_reject") &&
        payload.selected.kind === "recharge"
      ) {
        const action = confirmState.type === "recharge_approve" ? "approve" : "reject";
        const res = await fetch(`/api/admin/recharges/${payload.selected.id}/actions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, reason }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) throw new Error(data?.error ?? "充值审核操作失败");
        toast.success(action === "approve" ? "充值已审核通过并入账" : "充值已审核拒绝");
      }
      setConfirmState(null);
      await refreshCurrent();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "操作失败");
    } finally {
      setActionBusy(null);
    }
  };

  const handleManualDeliverSubmit = async () => {
    if (!deliverTarget) return;
    if (!deliverContent.trim()) {
      toast.error("请输入发货内容（卡密 / 账号 / 说明）");
      return;
    }
    setActionBusy("manual_deliver");
    try {
      const res = await fetch(
        `/api/admin/orders/${deliverTarget.orderId}/items/${deliverTarget.itemId}/deliver`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            delivery_content: deliverContent.trim(),
            delivery_note: deliverNote.trim() || null,
          }),
        }
      );
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error ?? "手动发货失败");
      toast.success("手动发货成功并已记录交付");
      setDeliverTarget(null);
      setDeliverContent("");
      setDeliverNote("");
      await refreshCurrent();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "手动发货失败");
    } finally {
      setActionBusy(null);
    }
  };

  const selected = payload?.selected ?? null;

  return (
    <div className="space-y-4 pb-8">
      {/* 顶部聚合搜索胶囊卡 */}
      <GlassCard variant="elevated" padding="md">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="输入订单号 JL… / 充值单 RC… / 会话 PS… / 退款 RF… / 对账 REC… / 邮箱 / 渠道单号 / 哈希"
                className="h-11 rounded-2xl border-white/80 bg-white/85 pl-10 pr-28 text-sm shadow-inner focus-visible:ring-[#3f63dc]"
              />
              {inputValue.trim() && (
                <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
                  <GlassPill tone="info">{liveClassification.label}</GlassPill>
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="submit"
                disabled={loading}
                className="h-11 rounded-2xl bg-[#3f63dc] px-5 text-sm font-medium text-white hover:bg-[#3152c4]"
              >
                {loading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Search className="mr-1.5 h-4 w-4" />}
                一屏查单
              </Button>
              {selected && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={loading}
                  onClick={() => void refreshCurrent()}
                  className="h-11 rounded-2xl border-white/90 bg-white/75 px-3.5 text-slate-700 hover:bg-white"
                  title="刷新当前记录"
                >
                  <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
                </Button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Sparkles className="h-3.5 w-3.5 text-[#3f63dc]" />
            <span>一框聚合订单、支付会话、回调、对账、发货、退款与买家档案；所有写操作均复用受审计的官方后台接口。</span>
          </div>
        </form>
      </GlassCard>

      {error && <AdminErrorState description={error} onRetry={() => void refreshCurrent()} />}

      {/* 多条候选切换条 */}
      {payload && payload.candidates.length > 1 && (
        <GlassCard variant="subtle" padding="sm">
          <div className="mb-2 flex items-center justify-between text-xs font-medium text-slate-600">
            <span>共命中 {payload.candidates.length} 条关联记录，点击切换查看</span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {payload.candidates.map((cand) => {
              const isSelected = selected?.kind === cand.kind && selected?.id === cand.id;
              return (
                <button
                  key={`${cand.kind}:${cand.id}`}
                  type="button"
                  onClick={() => selectCandidate(cand)}
                  className={cn(
                    "flex min-w-[210px] shrink-0 flex-col gap-1 rounded-2xl border px-3 py-2 text-left transition-colors",
                    isSelected
                      ? "border-[#9db3ec] bg-[#edf3ff] text-[#2443a6]"
                      : "border-white/80 bg-white/75 text-slate-700 hover:bg-white"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-semibold">{cand.businessNo}</span>
                    <GlassPill tone={statusTone(cand.status)} className="px-2 py-0 text-[11px]">
                      {statusLabel(cand.status)}
                    </GlassPill>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="truncate">{cand.matchReason}</span>
                    <span className="font-mono font-medium text-slate-700">
                      {formatMoney(cand.amount, cand.currency)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </GlassCard>
      )}

      {/* 空态引导 */}
      {!loading && !error && !selected && (
        <GlassCard padding="lg">
          <AdminEmptyState
            title={payload?.query ? `未找到与「${payload.query}」匹配的订单或充值` : "输入任意单号、邮箱或渠道流水号开始查单"}
            description="支持自动识别订单号（JL…）、充值单号（RC…）、支付会话（PS…）、退款单（RF…）、余额流水（BT…）、对账单（REC…）、买家邮箱、渠道单号或链上交易哈希。"
          />
        </GlassCard>
      )}

      {/* 订单聚合视图 */}
      {selected?.kind === "order" && (
        <OrderLookupView
          order={selected}
          isSuperAdmin={Boolean(payload?.isSuperAdmin)}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          actionBusy={actionBusy}
          onCopy={copyText}
          onRetryAutoDelivery={() => void handleRetryAutoDelivery(selected.id)}
          onOpenCloseUnpaid={() =>
            setConfirmState({
              type: "expire_unpaid",
              title: `关闭未支付订单 ${selected.orderNo}`,
              description: "仅限确认买家未付款的待支付订单。关闭后将释放预占库存，操作不可逆。",
              tone: "warning",
              confirmLabel: "确认关闭订单",
              requireReason: true,
              defaultReason: "核实渠道未付款，后台关闭未支付订单",
            })
          }
          onOpenMarkFailed={() =>
            setConfirmState({
              type: "mark_failed",
              title: `标记交付失败 ${selected.orderNo}`,
              description: "仅用于已支付但供应商/库存无法交付的订单，便于后续人工补发或发起退款。",
              tone: "warning",
              confirmLabel: "确认标记失败",
              requireReason: true,
              defaultReason: "",
            })
          }
          onOpenRefund={() =>
            setConfirmState({
              type: "refund_order",
              title: `订单退款到余额 ${selected.orderNo}`,
              description: `仅超级管理员可执行。商品当前最高可退 ${formatMoney(selected.refundableCap, selected.currency)}（增值服务费不参与退款）。`,
              tone: "danger",
              confirmLabel: "确认退款到余额",
              requireReason: true,
              defaultReason: "",
            })
          }
          onOpenManualDeliver={(itemId, productName) => {
            setDeliverTarget({ orderId: selected.id, itemId, productName });
            setDeliverContent("");
            setDeliverNote("");
          }}
          onRecheckReconciliation={handleRecheckReconciliation}
          onSelectRelated={selectById}
        />
      )}

      {/* 充值聚合视图 */}
      {selected?.kind === "recharge" && (
        <RechargeLookupView
          recharge={selected}
          isSuperAdmin={Boolean(payload?.isSuperAdmin)}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          actionBusy={actionBusy}
          onCopy={copyText}
          onRecheckReconciliation={handleRecheckReconciliation}
          onApprove={() =>
            setConfirmState({
              type: "recharge_approve",
              title: `审核通过并入账 ${selected.rechargeNo}`,
              description: `确认已核实渠道真实到账 ${formatMoney(selected.amount, selected.currency)}？执行后将原子增加客户站内余额并写入流水。`,
              tone: "warning",
              confirmLabel: "确认通过入账",
              requireReason: true,
              defaultReason: "已核对渠道收款记录，确认入账",
            })
          }
          onReject={() =>
            setConfirmState({
              type: "recharge_reject",
              title: `拒绝充值申请 ${selected.rechargeNo}`,
              description: "拒绝后不会向客户入账，请填写明确拒绝原因写入审计日志。",
              tone: "danger",
              confirmLabel: "确认拒绝",
              requireReason: true,
              defaultReason: "",
            })
          }
          onSelectRelated={selectById}
        />
      )}

      {/* 高风险二次确认弹窗 */}
      <GlassConfirmDialog
        open={Boolean(confirmState)}
        onOpenChange={(open) => !open && setConfirmState(null)}
        title={confirmState?.title ?? ""}
        description={confirmState?.description ?? ""}
        tone={confirmState?.tone ?? "warning"}
        confirmLabel={confirmState?.confirmLabel ?? "确认"}
        requireReason={confirmState?.requireReason ?? true}
        defaultReason={confirmState?.defaultReason ?? ""}
        submitting={Boolean(actionBusy)}
        extraContent={
          confirmState?.type === "refund_order" && selected?.kind === "order" ? (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                退款金额（CNY，留空默认退满商品可退上限 {formatMoney(selected.refundableCap, selected.currency)}）
              </label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                max={selected.refundableCap > 0 ? selected.refundableCap : undefined}
                value={refundAmountInput}
                onChange={(e) => setRefundAmountInput(e.target.value)}
                className="rounded-xl border-slate-200 bg-white/90 font-mono text-sm"
              />
            </div>
          ) : null
        }
        onConfirm={handleConfirmAction}
      />

      {/* 逐项手动发货弹窗 */}
      <Dialog open={Boolean(deliverTarget)} onOpenChange={(open) => !open && setDeliverTarget(null)}>
        <DialogContent className="rounded-[22px] border-white/95 bg-white/95 p-6 backdrop-blur-xl sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-slate-900">逐项手动发货</DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              商品：{deliverTarget?.productName}（调用官方 `/deliver` 接口并发送交付通知）
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">发货内容（卡密 / 账号密码 / 使用说明）</label>
              <Textarea
                rows={4}
                value={deliverContent}
                onChange={(e) => setDeliverContent(e.target.value)}
                placeholder="请输入交付给买家的完整内容"
                className="rounded-xl border-slate-200 bg-white font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">内部备注（仅管理员可见，可选）</label>
              <Input
                value={deliverNote}
                onChange={(e) => setDeliverNote(e.target.value)}
                placeholder="例如：手工从备用池补发"
                className="rounded-xl border-slate-200 bg-white text-sm"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setDeliverTarget(null)} className="rounded-xl">
              取消
            </Button>
            <Button
              type="button"
              disabled={actionBusy === "manual_deliver"}
              onClick={() => void handleManualDeliverSubmit()}
              className="rounded-xl bg-[#3f63dc] text-white hover:bg-[#3152c4]"
            >
              {actionBusy === "manual_deliver" ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="mr-1.5 h-3.5 w-3.5" />
              )}
              确认发货
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AdviceBanner({ advice }: { advice: LookupOrderDetail["advice"] }) {
  const toneBox: Record<typeof advice.tone, string> = {
    danger: "border-rose-200/90 bg-rose-50/85 text-rose-900",
    warning: "border-amber-200/90 bg-amber-50/85 text-amber-900",
    info: "border-blue-200/90 bg-blue-50/85 text-blue-900",
    success: "border-emerald-200/90 bg-emerald-50/85 text-emerald-900",
    neutral: "border-slate-200/90 bg-slate-50/85 text-slate-800",
  };
  return (
    <div className={cn("flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs", toneBox[advice.tone])}>
      {advice.tone === "danger" ? (
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
      ) : advice.tone === "warning" ? (
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      ) : advice.tone === "success" ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
      ) : (
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
      )}
      <div className="min-w-0 space-y-0.5">
        <div className="font-semibold">下一步建议：{advice.title}</div>
        <div className="leading-5 opacity-90">{advice.detail}</div>
      </div>
    </div>
  );
}

function BuyerSidebarCard({
  buyer,
  onSelectRelated,
}: {
  buyer: LookupOrderDetail["buyer"];
  onSelectRelated: (kind: "order" | "recharge", id: string, label: string) => void;
}) {
  return (
    <GlassCard className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <User className="h-4 w-4 text-[#3f63dc]" />
          <span>买家档案</span>
        </div>
        {buyer.userId && (
          <Link
            prefetch={false}
            href={`/admin/users/${buyer.userId}`}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#3f63dc] hover:underline"
          >
            用户详情
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>

      <div className="space-y-2 rounded-2xl border border-white/80 bg-white/70 p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500">联系邮箱</span>
          <span className="truncate font-medium text-slate-900">{buyer.displayEmail ?? "游客 / 未绑定"}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500">账户余额</span>
          <span className="font-mono font-semibold text-slate-900">{formatMoney(buyer.balance)}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500">账户 / 风控</span>
          <div className="flex items-center gap-1.5">
            {buyer.accountStatus && (
              <GlassPill tone={statusTone(buyer.accountStatus)} className="px-2 py-0 text-[11px]">
                {statusLabel(buyer.accountStatus)}
              </GlassPill>
            )}
            {buyer.riskStatus && (
              <GlassPill tone={statusTone(buyer.riskStatus)} className="px-2 py-0 text-[11px]">
                {statusLabel(buyer.riskStatus)}
              </GlassPill>
            )}
            {!buyer.accountStatus && !buyer.riskStatus && <span className="text-slate-400">—</span>}
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-700">近期订单（点击原地切换）</div>
        {buyer.recentOrders.length === 0 ? (
          <div className="text-xs text-slate-400">暂无其他订单</div>
        ) : (
          <div className="space-y-1.5">
            {buyer.recentOrders.map((ro) => (
              <button
                key={ro.id}
                type="button"
                onClick={() => onSelectRelated("order", ro.id, ro.orderNo)}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/80 bg-white/70 px-2.5 py-2 text-left text-xs transition-colors hover:border-[#cddbf8] hover:bg-[#f4f8ff]"
              >
                <div className="min-w-0">
                  <div className="truncate font-mono font-medium text-slate-800">{ro.orderNo}</div>
                  <div className="text-[11px] text-slate-400">{formatTime(ro.createdAt)}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-mono font-semibold text-slate-900">{formatMoney(ro.totalAmount)}</div>
                  <div className="text-[11px] text-slate-500">{statusLabel(ro.status)}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-700">近期充值</div>
        {buyer.recentRecharges.length === 0 ? (
          <div className="text-xs text-slate-400">暂无充值记录</div>
        ) : (
          <div className="space-y-1.5">
            {buyer.recentRecharges.map((rr) => (
              <button
                key={rr.id}
                type="button"
                onClick={() => onSelectRelated("recharge", rr.id, rr.rechargeNo)}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/80 bg-white/70 px-2.5 py-2 text-left text-xs transition-colors hover:border-[#cddbf8] hover:bg-[#f4f8ff]"
              >
                <div className="min-w-0">
                  <div className="truncate font-mono font-medium text-slate-800">{rr.rechargeNo}</div>
                  <div className="text-[11px] text-slate-400">{formatTime(rr.createdAt)}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-mono font-semibold text-slate-900">{formatMoney(rr.amount)}</div>
                  <div className="text-[11px] text-slate-500">{statusLabel(rr.status)}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </GlassCard>
  );
}

function OrderLookupView({
  order,
  isSuperAdmin,
  activeTab,
  setActiveTab,
  actionBusy,
  onCopy,
  onRetryAutoDelivery,
  onOpenCloseUnpaid,
  onOpenMarkFailed,
  onOpenRefund,
  onOpenManualDeliver,
  onRecheckReconciliation,
  onSelectRelated,
}: {
  order: LookupOrderDetail;
  isSuperAdmin: boolean;
  activeTab: "overview" | "payments" | "timeline";
  setActiveTab: (v: "overview" | "payments" | "timeline") => void;
  actionBusy: string | null;
  onCopy: (v: string, label: string) => void;
  onRetryAutoDelivery: () => void;
  onOpenCloseUnpaid: () => void;
  onOpenMarkFailed: () => void;
  onOpenRefund: () => void;
  onOpenManualDeliver: (itemId: string, productName: string) => void;
  onRecheckReconciliation: (id: string) => void;
  onSelectRelated: (kind: "order" | "recharge", id: string, label: string) => void;
}) {
  const canRetryDelivery =
    order.paymentStatus === "paid" && !["refunded", "cancelled", "expired"].includes(order.status ?? "");
  const canCloseUnpaid = order.paymentStatus !== "paid" && order.status === "pending_payment";
  const canRefund = isSuperAdmin && order.paymentStatus === "paid" && order.refundableCap > 0 && order.status !== "refunded";

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-8">
        {/* 头部总览玻璃卡 */}
        <GlassCard variant="elevated" className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-lg font-bold tracking-tight text-slate-900">{order.orderNo}</span>
                <button
                  type="button"
                  onClick={() => onCopy(order.orderNo, "订单号")}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  title="复制订单号"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <GlassPill tone={statusTone(order.status)}>订单：{statusLabel(order.status)}</GlassPill>
                <GlassPill tone={statusTone(order.paymentStatus)}>支付：{statusLabel(order.paymentStatus)}</GlassPill>
                {order.deliveryStatus && (
                  <GlassPill tone={statusTone(order.deliveryStatus)}>交付：{statusLabel(order.deliveryStatus)}</GlassPill>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span>下单：{formatTime(order.createdAt)}</span>
                {order.paidAt && <span>支付：{formatTime(order.paidAt)}</span>}
                <span>支付方式：{getPaymentChannelLabel(order.paymentMethod)}</span>
              </div>
            </div>

            <div className="text-right">
              <div className="font-mono text-2xl font-bold text-slate-900">
                {formatMoney(order.totalAmount, order.currency)}
              </div>
              <div className="text-[11px] text-slate-500">
                小计 {formatMoney(order.subtotal, order.currency)}
                {order.addonAmount > 0 && ` + 增值 ${formatMoney(order.addonAmount, order.currency)}`}
                {order.discountAmount > 0 && ` − 优惠 ${formatMoney(order.discountAmount, order.currency)}`}
                {order.refundedAmount > 0 && ` · 已退 ${formatMoney(order.refundedAmount, order.currency)}`}
              </div>
            </div>
          </div>

          <AdviceBanner advice={order.advice} />

          {/* 就地操作栏 */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {canRetryDelivery && (
              <>
                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(actionBusy)}
                  onClick={onRetryAutoDelivery}
                  className="rounded-xl bg-[#3f63dc] text-xs text-white hover:bg-[#3152c4]"
                >
                  {actionBusy === "retry_auto_delivery" ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  重试自动发货
                </Button>
                {!["delivered", "completed"].includes(String(order.deliveryStatus ?? "")) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={Boolean(actionBusy)}
                    onClick={onOpenMarkFailed}
                    className="rounded-xl border-amber-300 bg-amber-50/80 text-xs text-amber-800 hover:bg-amber-100"
                  >
                    <AlertTriangle className="mr-1.5 h-3.5 w-3.5" />
                    标记交付失败
                  </Button>
                )}
              </>
            )}
            {canCloseUnpaid && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={Boolean(actionBusy)}
                onClick={onOpenCloseUnpaid}
                className="rounded-xl border-amber-300 bg-amber-50/80 text-xs text-amber-800 hover:bg-amber-100"
              >
                <XCircle className="mr-1.5 h-3.5 w-3.5" />
                关闭未支付
              </Button>
            )}
            {canRefund && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={Boolean(actionBusy)}
                onClick={onOpenRefund}
                className="rounded-xl border-rose-300 bg-rose-50/80 text-xs text-rose-700 hover:bg-rose-100"
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                退款到余额（超管）
              </Button>
            )}
            <Link
              prefetch={false}
              href={`/admin/orders?search=${encodeURIComponent(order.orderNo)}`}
              className="ml-auto inline-flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white"
            >
              在订单页打开
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </GlassCard>

        {/* 分段 Tab */}
        <GlassSegmentedTabs
          value={activeTab}
          onChange={setActiveTab}
          ariaLabel="订单详情分区"
          options={[
            { value: "overview", label: "商品与交付", badge: order.items.length },
            {
              value: "payments",
              label: "支付 / 回调 / 对账 / 退款",
              badge: order.sessions.length + order.reconciliations.length + order.refunds.length,
            },
            { value: "timeline", label: "统一时间线", badge: order.timeline.length },
          ]}
        />

        {activeTab === "overview" && (
          <GlassCard className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Package className="h-4 w-4 text-[#3f63dc]" />
              <span>商品明细与交付状态</span>
            </div>
            <div className="space-y-2.5">
              {order.items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/85 bg-white/75 p-3.5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="text-sm font-medium text-slate-900">
                      {item.productName}
                      {item.skuTitle && <span className="ml-2 text-xs text-slate-500">({item.skuTitle})</span>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>数量 × {item.quantity}</span>
                      <span>单价 {formatMoney(item.unitPrice, order.currency)}</span>
                      <span>交付类型：{item.deliveryType ?? "—"}</span>
                      <GlassPill tone={statusTone(item.deliveryStatus)} className="px-2 py-0 text-[11px]">
                        {statusLabel(item.deliveryStatus)}
                      </GlassPill>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-slate-900">
                      {formatMoney(item.totalPrice, order.currency)}
                    </span>
                    {order.paymentStatus === "paid" &&
                      !["delivered", "completed"].includes(String(item.deliveryStatus ?? "")) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onOpenManualDeliver(item.id, item.productName)}
                          className="rounded-xl border-[#cddbf8] bg-[#eef4ff] text-xs text-[#2f51bc] hover:bg-[#e1ecff]"
                        >
                          <Send className="mr-1 h-3 w-3" />
                          手动发货
                        </Button>
                      )}
                  </div>
                </div>
              ))}
            </div>

            {order.addons.length > 0 && (
              <div className="space-y-2 border-t border-slate-200/70 pt-3">
                <div className="text-xs font-semibold text-slate-700">增值服务快照（不可退）</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {order.addons.map((addon) => (
                    <div key={addon.id} className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-2.5 text-xs">
                      <div className="flex items-center justify-between font-medium text-slate-900">
                        <span>{addon.serviceName}</span>
                        <span className="font-mono">{formatMoney(addon.price, order.currency)}</span>
                      </div>
                      {addon.warrantyExpiresAt && (
                        <div className="mt-1 text-[11px] text-slate-500">
                          质保至：{formatTime(addon.warrantyExpiresAt)}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {order.deliveries.length > 0 && (
              <div className="space-y-2 border-t border-slate-200/70 pt-3">
                <div className="text-xs font-semibold text-slate-700">交付记录（{order.deliveries.length}）</div>
                <div className="space-y-1.5">
                  {order.deliveries.map((d) => (
                    <div
                      key={d.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/80 bg-white/70 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <GlassPill tone={statusTone(d.deliveryStatus)} className="px-2 py-0 text-[11px]">
                          {statusLabel(d.deliveryStatus)}
                        </GlassPill>
                        <span className="text-slate-600">{d.deliveryType ?? "—"}</span>
                        {d.hasContent && <span className="text-emerald-700">已写入交付内容</span>}
                        {d.failureReason && <span className="text-rose-600">原因：{d.failureReason}</span>}
                      </div>
                      <span className="text-slate-400">{formatTime(d.deliveredAt)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </GlassCard>
        )}

        {activeTab === "payments" && (
          <div className="space-y-4">
            <SessionsAndReconciliationsCards
              sessions={order.sessions}
              callbacks={order.callbacks}
              reconciliations={order.reconciliations}
              currency={order.currency}
              actionBusy={actionBusy}
              onRecheck={onRecheckReconciliation}
            />

            <GlassCard className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Wallet className="h-4 w-4 text-[#3f63dc]" />
                <span>退款记录与余额流水</span>
              </div>
              {order.refunds.length === 0 && order.balanceTransactions.length === 0 ? (
                <div className="text-xs text-slate-400">暂无退款申请或关联余额流水</div>
              ) : (
                <div className="space-y-2 text-xs">
                  {order.refunds.map((rf) => (
                    <div key={rf.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/80 bg-white/75 px-3 py-2">
                      <div>
                        <span className="font-mono font-semibold text-slate-800">{rf.refundNo}</span>
                        <span className="ml-2 text-slate-500">{rf.reason ?? "—"}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-rose-700">{formatMoney(rf.amount, order.currency)}</span>
                        <GlassPill tone={statusTone(rf.status)} className="px-2 py-0 text-[11px]">
                          {statusLabel(rf.status)}
                        </GlassPill>
                      </div>
                    </div>
                  ))}
                  {order.balanceTransactions.map((bt) => (
                    <div key={bt.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/80 bg-white/75 px-3 py-2">
                      <div>
                        <span className="font-mono font-medium text-slate-800">{bt.transactionNo ?? bt.id.slice(0, 8)}</span>
                        <span className="ml-2 text-slate-500">{bt.businessType ?? "—"} · {bt.remark ?? ""}</span>
                      </div>
                      <div className="flex items-center gap-2 font-mono">
                        <span className={bt.direction === "in" ? "text-emerald-700" : "text-slate-800"}>
                          {bt.direction === "in" ? "+" : "-"}
                          {formatMoney(bt.amount, order.currency)}
                        </span>
                        <span className="text-[11px] text-slate-400">{formatTime(bt.createdAt)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>
          </div>
        )}

        {activeTab === "timeline" && <TimelineCard events={order.timeline} />}
      </div>

      <div className="lg:col-span-4">
        <BuyerSidebarCard buyer={order.buyer} onSelectRelated={onSelectRelated} />
      </div>
    </div>
  );
}

function RechargeLookupView({
  recharge,
  isSuperAdmin,
  activeTab,
  setActiveTab,
  actionBusy,
  onCopy,
  onRecheckReconciliation,
  onApprove,
  onReject,
  onSelectRelated,
}: {
  recharge: LookupRechargeDetail;
  isSuperAdmin: boolean;
  activeTab: "overview" | "payments" | "timeline";
  setActiveTab: (v: "overview" | "payments" | "timeline") => void;
  actionBusy: string | null;
  onCopy: (v: string, label: string) => void;
  onRecheckReconciliation: (id: string) => void;
  onApprove: () => void;
  onReject: () => void;
  onSelectRelated: (kind: "order" | "recharge", id: string, label: string) => void;
}) {
  const canReview =
    isSuperAdmin && ["submitted", "pending_review", "reviewing", "manual_review"].includes(String(recharge.status ?? "").toLowerCase());

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-8">
        <GlassCard variant="elevated" className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-lg font-bold tracking-tight text-slate-900">{recharge.rechargeNo}</span>
                <button
                  type="button"
                  onClick={() => onCopy(recharge.rechargeNo, "充值单号")}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <GlassPill tone={statusTone(recharge.status)}>充值：{statusLabel(recharge.status)}</GlassPill>
                {recharge.provider && <GlassPill tone="info">{statusLabel(recharge.provider)}</GlassPill>}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span>创建：{formatTime(recharge.createdAt)}</span>
                {recharge.expiresAt && <span>过期：{formatTime(recharge.expiresAt)}</span>}
                <span>渠道：{recharge.channelName || getPaymentChannelLabel(recharge.channelCode)}</span>
              </div>
            </div>

            <div className="text-right">
              <div className="font-mono text-2xl font-bold text-slate-900">
                {formatMoney(recharge.amount, recharge.currency)}
              </div>
              <div className="text-[11px] text-slate-500">
                实付 {formatMoney(recharge.payableAmount, recharge.currency)} · 入账{" "}
                {formatMoney(recharge.creditedAmount, recharge.currency)}
              </div>
            </div>
          </div>

          <AdviceBanner advice={recharge.advice} />

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {canReview && (
              <>
                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(actionBusy)}
                  onClick={onApprove}
                  className="rounded-xl bg-emerald-600 text-xs text-white hover:bg-emerald-700"
                >
                  <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                  通过并入账（超管）
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(actionBusy)}
                  onClick={onReject}
                  className="rounded-xl border-rose-300 bg-rose-50/80 text-xs text-rose-700 hover:bg-rose-100"
                >
                  <XCircle className="mr-1.5 h-3.5 w-3.5" />
                  拒绝充值
                </Button>
              </>
            )}
            <Link
              prefetch={false}
              href={`/admin/recharges?search=${encodeURIComponent(recharge.rechargeNo)}`}
              className="ml-auto inline-flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white"
            >
              在充值页打开
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </GlassCard>

        <GlassSegmentedTabs
          value={activeTab}
          onChange={setActiveTab}
          ariaLabel="充值详情分区"
          options={[
            { value: "overview", label: "审核与流水", badge: recharge.reviewEvents.length + recharge.balanceTransactions.length },
            { value: "payments", label: "支付会话与对账", badge: recharge.sessions.length + recharge.reconciliations.length },
            { value: "timeline", label: "统一时间线", badge: recharge.timeline.length },
          ]}
        />

        {activeTab === "overview" && (
          <GlassCard className="space-y-4 text-xs">
            <div className="font-semibold text-slate-900">审核事件与入账流水</div>
            {recharge.reviewEvents.length === 0 && recharge.balanceTransactions.length === 0 ? (
              <div className="text-slate-400">暂无审核事件或入账记录</div>
            ) : (
              <div className="space-y-2">
                {recharge.reviewEvents.map((ev) => (
                  <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/80 bg-white/75 px-3 py-2">
                    <div>
                      <span className="font-medium text-slate-800">{ev.action ?? "状态变更"}</span>
                      <span className="ml-2 text-slate-500">
                        {statusLabel(ev.fromStatus)} → {statusLabel(ev.toStatus)}
                      </span>
                      {ev.reason && <span className="ml-2 text-slate-600">（{ev.reason}）</span>}
                    </div>
                    <span className="text-slate-400">{formatTime(ev.createdAt)}</span>
                  </div>
                ))}
                {recharge.balanceTransactions.map((bt) => (
                  <div key={bt.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2">
                    <div className="font-mono font-medium text-emerald-900">
                      {bt.transactionNo ?? bt.id.slice(0, 8)} · +{formatMoney(bt.amount, recharge.currency)}
                    </div>
                    <span className="text-slate-500">{formatTime(bt.createdAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        )}

        {activeTab === "payments" && (
          <SessionsAndReconciliationsCards
            sessions={recharge.sessions}
            callbacks={recharge.callbacks}
            reconciliations={recharge.reconciliations}
            currency={recharge.currency}
            actionBusy={actionBusy}
            onRecheck={onRecheckReconciliation}
          />
        )}

        {activeTab === "timeline" && <TimelineCard events={recharge.timeline} />}
      </div>

      <div className="lg:col-span-4">
        <BuyerSidebarCard buyer={recharge.buyer} onSelectRelated={onSelectRelated} />
      </div>
    </div>
  );
}

function SessionsAndReconciliationsCards({
  sessions,
  callbacks,
  reconciliations,
  currency,
  actionBusy,
  onRecheck,
}: {
  sessions: LookupOrderDetail["sessions"];
  callbacks: LookupOrderDetail["callbacks"];
  reconciliations: LookupOrderDetail["reconciliations"];
  currency: string;
  actionBusy: string | null;
  onRecheck: (id: string) => void;
}) {
  const recheckable = new Set(["mismatched", "query_failed", "manual_review", "pending"]);

  return (
    <GlassCard className="space-y-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <CreditCard className="h-4 w-4 text-[#3f63dc]" />
        <span>支付会话、回调与对账</span>
      </div>

      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-700">支付会话（{sessions.length}）</div>
        {sessions.length === 0 ? (
          <div className="text-xs text-slate-400">暂无支付会话记录</div>
        ) : (
          <div className="space-y-1.5 text-xs">
            {sessions.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/80 bg-white/75 px-3 py-2">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-slate-800">{s.sessionNo}</span>
                    <GlassPill tone={statusTone(s.status)} className="px-2 py-0 text-[11px]">
                      {statusLabel(s.status)}
                    </GlassPill>
                    <span className="text-slate-500">
                      {s.provider ? statusLabel(s.provider) : "—"} / {getPaymentChannelLabel(s.channel)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    渠道单号：{s.providerOrderNo ?? "—"} · 过期：{formatTime(s.expiresAt)}
                  </div>
                </div>
                <div className="text-right font-mono">
                  <div className="font-semibold text-slate-900">{formatMoney(s.payableAmount ?? s.amount, currency)}</div>
                  <div className="text-[11px] text-slate-400">{formatTime(s.createdAt)}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-slate-200/70 pt-3">
        <div className="text-xs font-semibold text-slate-700">对账记录（{reconciliations.length}）</div>
        {reconciliations.length === 0 ? (
          <div className="text-xs text-slate-400">暂无对账记录</div>
        ) : (
          <div className="space-y-1.5 text-xs">
            {reconciliations.map((rec) => {
              const canRecheck = recheckable.has(String(rec.result ?? "").toLowerCase());
              return (
                <div key={rec.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/80 bg-white/75 px-3 py-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-slate-800">{rec.reconciliationNo}</span>
                      <GlassPill tone={statusTone(rec.result)} className="px-2 py-0 text-[11px]">
                        {statusLabel(rec.result)}
                      </GlassPill>
                      <span className="text-slate-500">
                        本地 {statusLabel(rec.localStatus)} / 渠道 {statusLabel(rec.providerStatus)}
                      </span>
                    </div>
                    {rec.errorMessage && <div className="text-[11px] text-rose-600">{rec.errorMessage}</div>}
                  </div>
                  <div className="flex items-center gap-2">
                    {canRecheck && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={actionBusy === `recheck:${rec.id}`}
                        onClick={() => onRecheck(rec.id)}
                        className="h-7 rounded-lg border-[#cddbf8] bg-[#eef4ff] px-2.5 text-[11px] text-[#2f51bc]"
                      >
                        {actionBusy === `recheck:${rec.id}` ? (
                          <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                        ) : (
                          <RefreshCw className="mr-1 h-3 w-3" />
                        )}
                        对账重查
                      </Button>
                    )}
                    <span className="text-[11px] text-slate-400">{formatTime(rec.checkedAt)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-slate-200/70 pt-3">
        <div className="text-xs font-semibold text-slate-700">回调日志（最近 {callbacks.length} 条）</div>
        {callbacks.length === 0 ? (
          <div className="text-xs text-slate-400">暂无回调日志</div>
        ) : (
          <div className="space-y-1.5 text-xs">
            {callbacks.map((cb) => (
              <div key={cb.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/80 bg-white/75 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-slate-700">{cb.sessionNo ?? "—"}</span>
                  <GlassPill tone={statusTone(cb.processStatus)} className="px-2 py-0 text-[11px]">
                    {statusLabel(cb.processStatus)}
                  </GlassPill>
                  {cb.httpStatus && <span className="font-mono text-[11px] text-slate-500">HTTP {cb.httpStatus}</span>}
                  {cb.errorMessage && <span className="text-[11px] text-rose-600">{cb.errorMessage}</span>}
                </div>
                <span className="text-[11px] text-slate-400">{formatTime(cb.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </GlassCard>
  );
}

function TimelineCard({ events }: { events: LookupOrderDetail["timeline"] }) {
  return (
    <GlassCard className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Clock3 className="h-4 w-4 text-[#3f63dc]" />
        <span>统一时间线</span>
      </div>
      {events.length === 0 ? (
        <div className="text-xs text-slate-400">暂无时间线事件</div>
      ) : (
        <ol className="space-y-2.5 border-l-2 border-[#d5e1fa] pl-4">
          {events.map((ev) => (
            <li key={ev.id} className="relative rounded-xl border border-white/80 bg-white/75 px-3 py-2 text-xs">
              <span className="absolute -left-[21px] top-3 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#3f63dc]" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GlassPill tone="info" className="px-2 py-0 text-[11px]">
                    {ev.source}
                  </GlassPill>
                  <span className="font-medium text-slate-900">{ev.title}</span>
                </div>
                <span className="text-[11px] text-slate-400">{formatTime(ev.occurredAt)}</span>
              </div>
              {ev.summary && <div className="mt-1 text-slate-600">{ev.summary}</div>}
            </li>
          ))}
        </ol>
      )}
    </GlassCard>
  );
}
