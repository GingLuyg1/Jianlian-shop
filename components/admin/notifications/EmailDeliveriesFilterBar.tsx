"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

import AdminDateRangePicker from "@/components/admin/v2/AdminDateRangePicker";
import { Button } from "@/components/ui/button";

const STATUS_OPTIONS = [
  ["", "全部状态"],
  ["pending", "待发送"],
  ["processing", "发送中"],
  ["sent", "已发送"],
  ["retrying", "待重试"],
  ["failed", "失败"],
  ["cancelled", "已取消"],
] as const;

const BUSINESS_OPTIONS = [
  ["", "全部业务"],
  ["order", "订单发货"],
  ["recharge", "账户充值"],
  ["ticket", "工单回复"],
  ["refund", "售后退款"],
] as const;

export default function EmailDeliveriesFilterBar({
  status,
  businessType,
  startDate,
  endDate,
  keyword,
}: {
  status: string;
  businessType: string;
  startDate: string;
  endDate: string;
  keyword: string;
}) {
  const router = useRouter();
  const [draftQ, setDraftQ] = useState(keyword);

  function pushParams(overrides: {
    status?: string;
    businessType?: string;
    startDate?: string;
    endDate?: string;
    q?: string;
  }) {
    const params = new URLSearchParams();
    const nextStatus = overrides.status !== undefined ? overrides.status : status;
    const nextBiz = overrides.businessType !== undefined ? overrides.businessType : businessType;
    const nextStart = overrides.startDate !== undefined ? overrides.startDate : startDate;
    const nextEnd = overrides.endDate !== undefined ? overrides.endDate : endDate;
    const nextQ = overrides.q !== undefined ? overrides.q : draftQ.trim();
    if (nextStatus) params.set("status", nextStatus);
    if (nextBiz) params.set("businessType", nextBiz);
    if (nextStart) params.set("startDate", nextStart);
    if (nextEnd) params.set("endDate", nextEnd);
    if (nextQ) params.set("q", nextQ);
    const qs = params.toString();
    router.push(qs ? `/admin/notifications/email-deliveries?${qs}` : "/admin/notifications/email-deliveries");
  }

  const hasFilters = Boolean(status || businessType || startDate || endDate || keyword);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        pushParams({ q: draftQ.trim() });
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <div className="relative min-w-[200px] flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          value={draftQ}
          onChange={(event) => setDraftQ(event.target.value)}
          placeholder="搜单号 / 收件人摘要 / 模板"
          className="h-9 w-full rounded-xl border border-white/80 bg-white/85 pl-9 pr-8 text-xs text-slate-800 shadow-sm backdrop-blur-sm focus:border-orange-300 focus:outline-none"
        />
        {draftQ ? (
          <button
            type="button"
            aria-label="清空搜索"
            onClick={() => {
              setDraftQ("");
              pushParams({ q: "" });
            }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <select
        aria-label="邮件状态"
        value={status}
        onChange={(event) => pushParams({ status: event.target.value })}
        className="h-9 rounded-xl border border-white/80 bg-white/85 px-2.5 text-xs text-slate-800 shadow-sm focus:border-orange-300 focus:outline-none"
      >
        {STATUS_OPTIONS.map(([val, label]) => (
          <option key={val || "all"} value={val}>{label}</option>
        ))}
      </select>

      <select
        aria-label="业务类型"
        value={businessType}
        onChange={(event) => pushParams({ businessType: event.target.value })}
        className="h-9 rounded-xl border border-white/80 bg-white/85 px-2.5 text-xs text-slate-800 shadow-sm focus:border-orange-300 focus:outline-none"
      >
        {BUSINESS_OPTIONS.map(([val, label]) => (
          <option key={val || "all"} value={val}>{label}</option>
        ))}
      </select>

      <AdminDateRangePicker
        startDate={startDate}
        endDate={endDate}
        onChange={(next) => pushParams({ startDate: next.startDate, endDate: next.endDate })}
      />

      <Button type="submit" size="sm" variant="outline" className="h-9 rounded-xl px-3 text-xs">
        搜索
      </Button>
      {hasFilters ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-9 rounded-xl px-2.5 text-xs text-slate-600"
          onClick={() => {
            setDraftQ("");
            router.push("/admin/notifications/email-deliveries");
          }}
        >
          重置
        </Button>
      ) : null}
    </form>
  );
}
