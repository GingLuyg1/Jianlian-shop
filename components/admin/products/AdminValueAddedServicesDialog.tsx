"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Pencil, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { AdminValueAddedServiceTemplate } from "@/lib/addons/value-added-service";

type ServiceRow = AdminValueAddedServiceTemplate & {
  bound_product_count?: number;
};

type FormDraft = {
  id: string | null;
  code: string;
  name: string;
  short_description: string;
  rights_text: string;
  default_price: string;
  warranty_days: string;
  replacement_limit: string;
  sort_order: string;
  is_active: boolean;
};

const EMPTY_DRAFT: FormDraft = {
  id: null,
  code: "",
  name: "",
  short_description: "",
  rights_text: "",
  default_price: "9.90",
  warranty_days: "30",
  replacement_limit: "0",
  sort_order: "10",
  is_active: true,
};

export function AdminValueAddedServicesDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [schemaReady, setSchemaReady] = useState(true);
  const [schemaMessage, setSchemaMessage] = useState("");
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [draft, setDraft] = useState<FormDraft | null>(null);
  const [saving, setSaving] = useState(false);

  const loadServices = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/value-added-services", { cache: "no-store" });
      const payload = (await res.json().catch(() => null)) as {
        services?: ServiceRow[];
        schemaReady?: boolean;
        message?: string;
        error?: string;
      } | null;
      if (!res.ok) throw new Error(payload?.error || "增值服务加载失败");
      setServices(payload && Array.isArray(payload.services) ? payload.services : []);
      setSchemaReady(payload?.schemaReady !== false);
      setSchemaMessage(payload?.message ?? "");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "增值服务加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadServices();
    } else {
      setDraft(null);
    }
  }, [loadServices, open]);

  const openEdit = (svc: ServiceRow) => {
    setDraft({
      id: svc.id,
      code: svc.code,
      name: svc.name,
      short_description: svc.short_description,
      rights_text: svc.rights_summary.join("\n"),
      default_price: svc.default_price.toFixed(2),
      warranty_days: String(svc.warranty_days),
      replacement_limit: String(svc.replacement_limit),
      sort_order: String(svc.sort_order),
      is_active: svc.is_active,
    });
  };

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const body = {
        code: draft.code.trim().toLowerCase(),
        name: draft.name.trim(),
        short_description: draft.short_description.trim(),
        rights_summary: draft.rights_text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean),
        default_price: Number(draft.default_price),
        warranty_days: Math.trunc(Number(draft.warranty_days) || 0),
        replacement_limit: Math.trunc(Number(draft.replacement_limit) || 0),
        sort_order: Math.trunc(Number(draft.sort_order) || 100),
        is_active: draft.is_active,
      };
      const url = draft.id
        ? `/api/admin/value-added-services/${draft.id}`
        : "/api/admin/value-added-services";
      const method = draft.id ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(payload?.error || "保存失败");
      toast.success(draft.id ? "增值服务模板已更新" : "增值服务模板已创建");
      setDraft(null);
      await loadServices();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (svc: ServiceRow, nextActive: boolean) => {
    try {
      const res = await fetch(`/api/admin/value-added-services/${svc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: nextActive }),
      });
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(payload?.error || "状态更新失败");
      setServices((current) =>
        current.map((item) => (item.id === svc.id ? { ...item, is_active: nextActive } : item))
      );
      toast.success(nextActive ? `已启用「${svc.name}」` : `已停用「${svc.name}」`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "状态更新失败");
    }
  };

  const handleDelete = async (svc: ServiceRow) => {
    if (!window.confirm(`确定删除增值服务模板「${svc.name}」吗？（已绑定商品时请先解绑或直接停用）`)) {
      return;
    }
    try {
      const res = await fetch(`/api/admin/value-added-services/${svc.id}`, { method: "DELETE" });
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(payload?.error || "删除失败");
      toast.success(`已删除「${svc.name}」`);
      await loadServices();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除失败");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] max-w-3xl flex-col overflow-hidden rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-amber-500" />
            商品增值服务模板管理
          </DialogTitle>
          <DialogDescription className="text-xs">
            配置可复用的增值保障服务（如 1v1 人工协助、延长质保、教程资料包）。创建后可在各商品的「编辑商品」弹窗中按需绑定与覆盖定价。
          </DialogDescription>
        </DialogHeader>

        {!schemaReady ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {schemaMessage || "增值服务数据表尚未初始化，请先在 Supabase SQL Editor 执行最新 Migration。"}
          </div>
        ) : null}

        {draft ? (
          <div className="space-y-3 overflow-y-auto pr-1 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-700">服务编码（唯一）*</label>
                <Input
                  value={draft.code}
                  onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                  placeholder="例如：vip_assist_1v1"
                  disabled={saving}
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">服务名称 *</label>
                <Input
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="例如：1v1 人工登录协助 + 30天延保"
                  disabled={saving}
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">默认售价（CNY）*</label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={draft.default_price}
                  onChange={(e) => setDraft({ ...draft, default_price: e.target.value })}
                  disabled={saving}
                  className="h-9 text-xs font-mono"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-700">质保天数</label>
                  <Input
                    type="number"
                    min="0"
                    value={draft.warranty_days}
                    onChange={(e) => setDraft({ ...draft, warranty_days: e.target.value })}
                    disabled={saving}
                    className="h-9 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">补发上限</label>
                  <Input
                    type="number"
                    min="0"
                    value={draft.replacement_limit}
                    onChange={(e) => setDraft({ ...draft, replacement_limit: e.target.value })}
                    disabled={saving}
                    className="h-9 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">排序权重</label>
                  <Input
                    type="number"
                    value={draft.sort_order}
                    onChange={(e) => setDraft({ ...draft, sort_order: e.target.value })}
                    disabled={saving}
                    className="h-9 text-xs font-mono"
                  />
                </div>
              </div>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">一句话简介（结算页卡片副标题）</label>
              <Input
                value={draft.short_description}
                onChange={(e) => setDraft({ ...draft, short_description: e.target.value })}
                placeholder="例如：客服远程协助首登与安全配置，新手省心推荐"
                disabled={saving}
                className="h-9 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">权益明细（每行一条，展示于权益对比与已生效卡片）</label>
              <Textarea
                rows={4}
                value={draft.rights_text}
                onChange={(e) => setDraft({ ...draft, rights_text: e.target.value })}
                placeholder={"专属客服 1v1 指导首次登录与二步验证配置\n30 天质保期内非违规异常优先响应处理\n增值服务费不参与退款"}
                disabled={saving}
                className="text-xs"
              />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="font-medium text-slate-700">启用状态（关闭后前台不可新选，不影响历史已购订单快照）</span>
              <Switch
                checked={draft.is_active}
                onCheckedChange={(checked) => setDraft({ ...draft, is_active: Boolean(checked) })}
                disabled={saving}
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setDraft(null)} disabled={saving}>
                返回列表
              </Button>
              <Button type="button" size="sm" onClick={() => void handleSave()} disabled={saving}>
                {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                保存模板
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500">共 {services.length} 个模板</span>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => void loadServices()} disabled={loading}>
                  <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                  刷新
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!schemaReady}
                  onClick={() => setDraft({ ...EMPTY_DRAFT })}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  新建模板
                </Button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
              {loading ? (
                <div className="flex items-center justify-center py-10 text-sm text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  加载中...
                </div>
              ) : services.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
                  暂无增值服务模板，点击右上角「新建模板」添加。
                </div>
              ) : (
                services.map((svc) => (
                  <div
                    key={svc.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-slate-900">{svc.name}</span>
                        <Badge variant="outline" className="font-mono text-[10px]">{svc.code}</Badge>
                        <Badge variant="secondary" className="text-[10px]">
                          默认 ¥{svc.default_price.toFixed(2)}
                        </Badge>
                        {svc.warranty_days > 0 ? (
                          <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700">
                            质保 {svc.warranty_days} 天
                          </Badge>
                        ) : null}
                        <span className="text-[11px] text-slate-500">
                          已绑定 {svc.bound_product_count ?? 0} 个商品
                        </span>
                      </div>
                      {svc.short_description ? (
                        <p className="text-slate-600">{svc.short_description}</p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Switch
                        checked={svc.is_active}
                        onCheckedChange={(next) => void handleToggleActive(svc, Boolean(next))}
                        aria-label={`启停 ${svc.name}`}
                      />
                      <Button type="button" size="sm" variant="outline" className="h-8 px-2" onClick={() => openEdit(svc)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                        onClick={() => void handleDelete(svc)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
