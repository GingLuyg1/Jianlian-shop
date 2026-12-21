"use client";

import { useState } from "react";
import { Check, Headphones, HelpCircle, Info, ShieldCheck, Sparkles } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import type { PublicProductValueAddedService } from "@/lib/addons/value-added-service";
import { resolvePublicDeliveryCopy } from "@/lib/products/delivery-and-stock";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";

export interface CheckoutAddonsCardProps {
  services: PublicProductValueAddedService[];
  selectedIds: string[];
  addonAmount: number;
  disabledByQuantity: boolean;
  locked: boolean;
  deliveryType?: string | null;
  deliveryMethod?: string | null;
  deliveryMetadata?: unknown;
  onToggle: (serviceId: string, checked: boolean) => void;
}

export function CheckoutAddonsCard({
  services,
  selectedIds,
  addonAmount,
  disabledByQuantity,
  locked,
  deliveryType,
  deliveryMethod,
  deliveryMetadata,
  onToggle,
}: CheckoutAddonsCardProps) {
  const [rightsOpen, setRightsOpen] = useState(false);

  if (!services || services.length === 0) return null;

  const selectedSet = new Set(selectedIds);
  const effectiveDisabled = locked || disabledByQuantity;
  const deliveryCopy = resolvePublicDeliveryCopy({
    deliveryType,
    deliveryMethod,
    metadata: deliveryMetadata,
  });

  return (
    <div
      data-testid="checkout-addons-section"
      className="shrink-0 rounded-2xl border border-slate-200/80 bg-slate-50/75 p-2.5"
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          <span className="truncate text-xs font-semibold text-slate-800">
            增值保障服务
          </span>
          <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200/80">
            按需可选
          </span>
        </div>
        <button
          type="button"
          onClick={() => setRightsOpen(true)}
          className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-primary hover:underline"
        >
          <HelpCircle className="h-3 w-3" />
          权益对比
        </button>
      </div>

      {disabledByQuantity ? (
        <div
          data-testid="checkout-addons-quantity-notice"
          className="mb-2 flex items-start justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/90 px-2.5 py-2 text-[11px] leading-4 text-amber-900"
        >
          <div className="flex min-w-0 items-start gap-1.5">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
            <div>
              <div className="font-medium">仅对单品进行增值服务</div>
              <div className="text-[10px] text-amber-800/90">
                数量调回 1 件可恢复可选（不自动勾选）
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openPublicSupport()}
            className="mt-0.5 inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-primary ring-1 ring-amber-200/90 transition hover:bg-white hover:underline"
          >
            <Headphones className="h-3 w-3" />
            如需批量联系客服
          </button>
        </div>
      ) : null}

      <div className="space-y-1.5">
        {services.map((service) => {
          const checked = !disabledByQuantity && selectedSet.has(service.id);
          return (
            <div
              key={service.id}
              data-testid={`checkout-addon-row-${service.code}`}
              className={cn(
                "rounded-xl border px-2.5 py-2 transition-colors",
                checked
                  ? "border-primary/40 bg-white shadow-[0_1px_3px_rgba(249,115,22,0.08)]"
                  : "border-slate-200/75 bg-white/80",
                effectiveDisabled && "opacity-65"
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <label
                  htmlFor={`checkout-addon-switch-${service.id}`}
                  className={cn(
                    "min-w-0 flex-1 select-none",
                    effectiveDisabled ? "cursor-not-allowed" : "cursor-pointer"
                  )}
                >
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-xs font-semibold text-slate-900">
                      {service.name}
                    </span>
                    {service.warrantyDays > 0 ? (
                      <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200/70">
                        质保 {service.warrantyDays} 天
                      </span>
                    ) : null}
                  </div>
                  {service.shortDescription ? (
                    <p className="mt-0.5 text-[11px] leading-4 text-slate-500">
                      {service.shortDescription}
                    </p>
                  ) : null}
                </label>

                <div className="flex shrink-0 items-center gap-2 pt-0.5">
                  <span
                    className={cn(
                      "text-xs font-semibold tabular-nums",
                      checked ? "text-primary" : "text-slate-700"
                    )}
                  >
                    +¥{service.price.toFixed(2)}
                  </span>
                  <Switch
                    id={`checkout-addon-switch-${service.id}`}
                    checked={checked}
                    disabled={effectiveDisabled}
                    onCheckedChange={(next) => onToggle(service.id, Boolean(next))}
                    aria-label={`选择增值服务：${service.name}`}
                    className="h-5 w-9 data-[state=checked]:bg-primary [&>span]:h-4 [&>span]:w-4 [&>span]:data-[state=checked]:translate-x-4"
                  />
                </div>
              </div>

              {checked && service.rightsSummary.length > 0 ? (
                <ul className="mt-1.5 space-y-0.5 border-t border-slate-100 pt-1.5 text-[11px] leading-4 text-slate-600">
                  {service.rightsSummary.slice(0, 3).map((item, idx) => (
                    <li key={idx} className="flex items-start gap-1">
                      <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })}
      </div>

      {selectedIds.length > 0 && !disabledByQuantity ? (
        <div
          data-testid="checkout-addons-selected-summary"
          className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-orange-50/75 px-2.5 py-1 text-[11px] text-orange-900"
        >
          <span>已选 {selectedIds.length} 项增值服务（服务费不参与退款）</span>
          <span className="shrink-0 font-semibold tabular-nums">+¥{addonAmount.toFixed(2)}</span>
        </div>
      ) : null}

      <Dialog open={rightsOpen} onOpenChange={setRightsOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-primary" />
              标准交付 vs 增值保障服务说明
            </DialogTitle>
            <DialogDescription className="text-xs">
              所有商品均默认享有基础交付与首登质保；增值服务完全按需自选，不强制捆绑。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-xs leading-5 text-slate-700">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="font-semibold text-slate-900">标准订单（不开启开关）</div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-600">
                <li>{deliveryCopy.addonStandardLineZh}</li>
                <li>享有商品页标注的基础首登质量保障，适合熟悉使用流程与多件批量采购客户</li>
              </ul>
            </div>

            <div className="rounded-xl border border-primary/25 bg-orange-50/40 p-3">
              <div className="font-semibold text-slate-900">开启增值保障服务（仅限单件订单）</div>
              <div className="mt-1.5 space-y-2">
                {services.map((svc) => (
                  <div key={svc.id} className="rounded-lg bg-white/90 p-2 ring-1 ring-slate-200/70">
                    <div className="flex items-center justify-between gap-2 font-semibold text-slate-900">
                      <span>{svc.name}</span>
                      <span className="text-primary tabular-nums">+¥{svc.price.toFixed(2)}</span>
                    </div>
                    {svc.shortDescription ? (
                      <p className="mt-0.5 text-[11px] text-slate-500">{svc.shortDescription}</p>
                    ) : null}
                    {svc.rightsSummary.length > 0 ? (
                      <ul className="mt-1 space-y-0.5 text-[11px] text-slate-600">
                        {svc.rightsSummary.map((line, i) => (
                          <li key={i} className="flex items-start gap-1">
                            <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600" />
                            <span>{line}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] leading-4 text-amber-900">
              <strong className="font-semibold">退款与适用说明：</strong>
              增值服务费不包含在退款范围内，退款仅退还商品本身售价至账户余额；且增值服务仅支持单件订单（数量为 1），优惠券仅抵扣商品售价。
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
