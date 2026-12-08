"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Save, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

type TemplateItem = {
  id: string;
  code: string;
  name: string;
  short_description: string;
  default_price: number;
  warranty_days: number;
  is_active: boolean;
  sort_order: number;
};

type BindingState = {
  bound: boolean;
  enabled: boolean;
  override_price: string;
  sort_order: string;
};

export function AdminProductAddonsBindingSection({
  productId,
}: {
  productId: string | null | undefined;
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [schemaReady, setSchemaReady] = useState(true);
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [map, setMap] = useState<Record<string, BindingState>>({});

  const loadBindings = useCallback(async () => {
    if (!productId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/products/${productId}/addons`, { cache: "no-store" });
      const payload = (await res.json().catch(() => null)) as {
        schemaReady?: boolean;
        templates?: TemplateItem[];
        bindings?: Array<{
          service_id: string;
          enabled: boolean;
          override_price: number | null;
          sort_order: number;
        }>;
        error?: string;
      } | null;
      if (!res.ok) throw new Error(payload?.error || "读取商品增值服务失败");
      setSchemaReady(payload?.schemaReady !== false);
      const list = payload && Array.isArray(payload.templates) ? payload.templates : [];
      setTemplates(list);
      const bindingByServiceId = new Map((payload?.bindings ?? []).map((b) => [b.service_id, b]));
      const nextMap: Record<string, BindingState> = {};
      for (const tpl of list) {
        const existing = bindingByServiceId.get(tpl.id);
        nextMap[tpl.id] = {
          bound: Boolean(existing),
          enabled: existing ? existing.enabled !== false : true,
          override_price:
            existing?.override_price !== null && existing?.override_price !== undefined
              ? String(existing.override_price)
              : "",
          sort_order: String(existing?.sort_order ?? tpl.sort_order ?? 100),
        };
      }
      setMap(nextMap);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "读取商品增值服务失败");
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    void loadBindings();
  }, [loadBindings]);

  const handleSave = async () => {
    if (!productId) return;
    setSaving(true);
    try {
      const bindings = templates
        .filter((tpl) => map[tpl.id]?.bound)
        .map((tpl) => {
          const st = map[tpl.id];
          return {
            service_id: tpl.id,
            enabled: st.enabled,
            override_price: st.override_price.trim() === "" ? null : Number(st.override_price),
            sort_order: Math.trunc(Number(st.sort_order) || tpl.sort_order || 100),
          };
        });
      const res = await fetch(`/api/admin/products/${productId}/addons`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bindings }),
      });
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(payload?.error || "保存绑定失败");
      toast.success(`已保存商品增值服务配置（当前绑定 ${bindings.length} 项）`);
      await loadBindings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存绑定失败");
    } finally {
      setSaving(false);
    }
  };

  if (!productId) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3 py-3 text-xs text-slate-500">
        请先保存创建商品，之后即可在此按商品灵活绑定增值保障服务与自定义定价。
      </div>
    );
  }

  if (!schemaReady) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
        增值服务数据表尚未初始化，执行数据库 Migration 后即可配置商品绑定。
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        正在加载增值服务配置...
      </div>
    );
  }

  if (templates.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3 py-3 text-xs text-slate-500">
        暂无可用的增值服务模板，请先在商品列表顶部点击「增值服务」创建服务模板。
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="space-y-2">
        {templates.map((tpl) => {
          const st = map[tpl.id] ?? {
            bound: false,
            enabled: true,
            override_price: "",
            sort_order: String(tpl.sort_order),
          };
          return (
            <div
              key={tpl.id}
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-xs"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <Switch
                  checked={st.bound && st.enabled}
                  onCheckedChange={(checked) =>
                    setMap((prev) => ({
                      ...prev,
                      [tpl.id]: {
                        ...st,
                        bound: Boolean(checked),
                        enabled: Boolean(checked),
                      },
                    }))
                  }
                  aria-label={`绑定增值服务 ${tpl.name}`}
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-900">
                    <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    <span>{tpl.name}</span>
                    <span className="text-[11px] font-normal text-slate-500">
                      (默认 ¥{tpl.default_price.toFixed(2)}{tpl.warranty_days > 0 ? ` · ${tpl.warranty_days}天质保` : ""})
                    </span>
                    {!tpl.is_active ? (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">模板已停用</span>
                    ) : null}
                  </div>
                  {tpl.short_description ? (
                    <div className="truncate text-[11px] text-slate-500">{tpl.short_description}</div>
                  ) : null}
                </div>
              </div>

              {st.bound ? (
                <div className="flex shrink-0 items-center gap-2">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder={`覆盖价(默认${tpl.default_price.toFixed(2)})`}
                    value={st.override_price}
                    onChange={(e) =>
                      setMap((prev) => ({
                        ...prev,
                        [tpl.id]: { ...st, override_price: e.target.value },
                      }))
                    }
                    className="h-8 w-36 text-xs font-mono"
                  />
                  <Input
                    type="number"
                    placeholder="排序"
                    value={st.sort_order}
                    onChange={(e) =>
                      setMap((prev) => ({
                        ...prev,
                        [tpl.id]: { ...st, sort_order: e.target.value },
                      }))
                    }
                    className="h-8 w-16 text-xs font-mono"
                  />
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="text-[11px] text-slate-500">
          绑定后的服务将在结算页「支付方式」下方以独立开关展示（默认关闭、仅单件生效）。
        </span>
        <Button type="button" size="sm" variant="outline" onClick={() => void handleSave()} disabled={saving}>
          {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1.5 h-3.5 w-3.5" />}
          保存增值服务绑定
        </Button>
      </div>
    </div>
  );
}
