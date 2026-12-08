"use client";

import { CheckCircle2, Headphones, ShieldCheck, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { OrderRecord } from "@/lib/orders/order-types";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";

function formatCny(amount: number | string | null | undefined, currency = "CNY") {
  const num = Number(amount ?? 0);
  const symbol = currency === "USD" ? "$" : "¥";
  return `${symbol}${Number.isFinite(num) ? num.toFixed(2) : "0.00"}`;
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getAddonStatusBadge(status: string, isPaidOrder: boolean) {
  const normalized = String(status || "").toLowerCase();
  if (normalized === "active" || (isPaidOrder && normalized === "pending_payment")) {
    return {
      label: "已生效",
      className: "border-emerald-200 bg-emerald-50 text-emerald-700",
    };
  }
  if (normalized === "fulfilled") {
    return {
      label: "已完成服务",
      className: "border-blue-200 bg-blue-50 text-blue-700",
    };
  }
  if (normalized === "expired") {
    return {
      label: "质保已到期",
      className: "border-slate-200 bg-slate-100 text-slate-600",
    };
  }
  if (normalized === "cancelled") {
    return {
      label: "已取消",
      className: "border-slate-200 bg-slate-100 text-slate-500",
    };
  }
  return {
    label: "待支付生效",
    className: "border-amber-200 bg-amber-50 text-amber-700",
  };
}

export function OrderAddonsSummaryCard({
  order,
  compact = false,
  className,
}: {
  order: OrderRecord;
  compact?: boolean;
  className?: string;
}) {
  const addons = Array.isArray(order.order_addons) ? order.order_addons : [];
  const addonAmount = Number(order.addon_amount ?? 0);
  if (addons.length === 0 && !(addonAmount > 0)) return null;

  const isPaid =
    order.payment_status === "paid" ||
    ["paid", "processing", "delivered", "completed"].includes(order.status);
  const currency = order.currency || "CNY";
  const subtotal = Number(order.subtotal ?? 0);
  const discount = Number(order.discount_amount ?? 0);
  const totalAmount = Number(order.total_amount ?? 0);

  return (
    <div
      data-testid="order-addons-summary-card"
      className={cn(
        "rounded-2xl border text-left",
        isPaid
          ? "border-emerald-200/90 bg-gradient-to-br from-emerald-50/80 via-white to-orange-50/40"
          : "border-orange-200/80 bg-orange-50/40",
        compact ? "p-3.5 text-xs" : "p-4 text-sm",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
          {isPaid ? (
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
          ) : (
            <Sparkles className="h-4 w-4 text-amber-500" />
          )}
          <span>{isPaid ? "增值保障服务已生效" : "已选增值保障服务"}</span>
        </div>
        <Badge
          variant="outline"
          className={cn(
            "text-[11px] font-semibold",
            isPaid
              ? "border-emerald-200 bg-emerald-100/80 text-emerald-800"
              : "border-amber-200 bg-amber-50 text-amber-700"
          )}
        >
          {isPaid ? "专属权益已开启" : `增值服务 +${formatCny(addonAmount, currency)}`}
        </Badge>
      </div>

      {/* 金额明细拆分 */}
      <div className="mt-2.5 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200/70 bg-white/85 px-3 py-2 text-xs sm:grid-cols-3">
        <div>
          <div className="text-[11px] text-slate-500">商品金额</div>
          <div className="font-semibold tabular-nums text-slate-900">
            {formatCny(subtotal, currency)}
            {discount > 0 ? (
              <span className="ml-1 text-[10px] font-normal text-emerald-700">
                (券 -{formatCny(discount, currency)})
              </span>
            ) : null}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500">增值服务费</div>
          <div className="font-semibold tabular-nums text-primary">
            +{formatCny(addonAmount, currency)}
          </div>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <div className="text-[11px] text-slate-500">订单总额</div>
          <div className="font-bold tabular-nums text-slate-900">
            {formatCny(totalAmount, currency)}
          </div>
        </div>
      </div>

      {/* 服务快照明细 */}
      {addons.length > 0 ? (
        <div className="mt-2.5 space-y-2">
          {addons.map((addon) => {
            const statusBadge = getAddonStatusBadge(addon.service_status, isPaid);
            return (
              <div
                key={addon.id}
                className="rounded-xl border border-slate-200/80 bg-white/90 p-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-900">{addon.service_name}</span>
                    <Badge variant="outline" className={cn("text-[10px]", statusBadge.className)}>
                      {statusBadge.label}
                    </Badge>
                    {addon.warranty_days > 0 ? (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                        质保 {addon.warranty_days} 天
                      </span>
                    ) : null}
                  </div>
                  <span className="font-semibold tabular-nums text-slate-800">
                    +{formatCny(addon.unit_price, currency)}
                  </span>
                </div>
                {addon.short_description ? (
                  <p className="mt-1 text-xs text-slate-500">{addon.short_description}</p>
                ) : null}
                {addon.warranty_expires_at ? (
                  <div className="mt-1 text-[11px] text-emerald-700">
                    质保有效期至：{formatDateTime(addon.warranty_expires_at)}
                  </div>
                ) : null}
                {addon.rights_summary.length > 0 ? (
                  <ul className="mt-1.5 space-y-0.5 text-[11px] text-slate-600">
                    {addon.rights_summary.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-1">
                        <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-4 text-slate-500">
        <span>提示：增值服务费不包含在退款范围内，退款仅退还商品本身售价至账户余额。</span>
        {isPaid ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => openPublicSupport()}
            className="h-7 shrink-0 rounded-lg border-emerald-200 bg-white px-2.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50"
          >
            <Headphones className="mr-1 h-3 w-3" />
            联系客服兑现服务
          </Button>
        ) : null}
      </div>
    </div>
  );
}
