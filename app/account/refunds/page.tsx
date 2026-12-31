"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCcw } from "lucide-react";

import glass from "@/components/account/AccountGlass.module.css";
import styles from "@/components/account/AccountCenter.module.css";
import { REFUND_STATUS_LABELS, formatMoney } from "@/lib/refunds/refund-utils";
import { cn } from "@/lib/utils";

type RefundRow = {
  id: string;
  refundNo: string;
  orderNo: string;
  requestedAmount: number;
  approvedAmount: number | null;
  currency: string;
  status: string;
  reasonCode: string;
  reasonDetail: string | null;
  reviewNote: string | null;
  refundMethod: string;
  createdAt: string | null;
  reviewedAt: string | null;
  completedAt: string | null;
};

export default function AccountRefundsPage() {
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRefunds = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/refunds?pageSize=50", { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "退款记录读取失败");
      setRefunds(Array.isArray(payload.refunds) ? payload.refunds : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "退款记录读取失败");
      setRefunds([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRefunds();
  }, [loadRefunds]);

  return (
    <div
      data-account-page="/account/refunds"
      data-account-ready={!loading && !error}
      aria-busy={loading}
      className={cn(
        `${glass.surface} ${styles.panel} ${styles.page} flex h-full min-h-0 flex-col overflow-hidden`,
        "max-md:border-0 max-md:shadow-none max-md:bg-transparent"
      )}
    >
      <div className={`${glass.hero} ${styles.pageHeader} max-md:px-4 max-md:py-3`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Link
              href="/account/orders"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-orange-600"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> 返回我的订单
            </Link>
            <h1 className="mt-2 text-xl font-semibold text-slate-950">退款 / 售后记录</h1>
            <p className="mt-1 text-sm text-slate-500">
              仅展示当前账号的历史退款和售后记录；如需处理，请联系人工客服。
            </p>
          </div>
          <button
            type="button"
            onClick={loadRefunds}
            className="inline-flex items-center gap-2 rounded-xl border border-[#ebd8c7]/80 bg-white/75 px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs backdrop-blur-md transition hover:border-orange-200 hover:bg-white"
          >
            <RefreshCcw className="h-3.5 w-3.5" /> 刷新
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 sm:px-6 max-md:px-1">
        <section
          className={cn(
            glass.table,
            "min-h-[320px] overflow-hidden rounded-2xl border border-white/80 bg-white/60 shadow-[0_14px_34px_-22px_rgba(133,82,43,0.22)] backdrop-blur-xl"
          )}
        >
          {loading ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-500">正在读取退款记录...</div>
          ) : error ? (
            <div className="flex h-64 items-center justify-center px-4 text-center text-sm text-red-500">{error}</div>
          ) : refunds.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center px-4 text-center">
              <div className="text-base font-semibold text-slate-900">暂无退款记录</div>
              <p className="mt-2 text-sm text-slate-500">如有退款或售后问题，请通过网站现有客服渠道联系人工处理。</p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-orange-100/70 md:hidden">
                {refunds.map((row) => (
                  <div key={row.id} className="space-y-2.5 p-4 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 break-all font-mono font-semibold text-slate-900">
                        {row.refundNo}
                      </span>
                      <span className="shrink-0 whitespace-nowrap rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-semibold text-orange-700">
                        {REFUND_STATUS_LABELS[row.status as keyof typeof REFUND_STATUS_LABELS] ?? row.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-slate-600">
                      <span>关联订单</span>
                      <Link href={`/account/orders/${row.orderNo}`} className="font-mono font-medium text-orange-600 hover:underline">
                        {row.orderNo}
                      </Link>
                    </div>
                    <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#faf5ef]/75 p-2.5">
                      <div>
                        <div className="text-[11px] text-slate-500">申请金额</div>
                        <div className="mt-0.5 font-mono font-semibold text-slate-900">
                          {formatMoney(row.requestedAmount, row.currency)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">批准金额</div>
                        <div className="mt-0.5 font-mono font-semibold text-slate-900">
                          {row.approvedAmount == null ? "-" : formatMoney(row.approvedAmount, row.currency)}
                        </div>
                      </div>
                    </div>
                    <div className="space-y-1 text-slate-600">
                      <div>原因：{row.reasonDetail || row.reasonCode}</div>
                      {row.reviewNote ? <div>说明：{row.reviewNote}</div> : null}
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-500">
                        <span>申请：{formatDate(row.createdAt)}</span>
                        <span>完成：{formatDate(row.completedAt)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <table className="min-w-[920px] w-full text-left text-sm">
                  <thead className="border-b border-[#eee1d4] bg-[#faf5ef]/85 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">退款单号</th>
                      <th className="px-4 py-3">订单号</th>
                      <th className="px-4 py-3">申请金额</th>
                      <th className="px-4 py-3">批准金额</th>
                      <th className="px-4 py-3">退款状态</th>
                      <th className="px-4 py-3">申请原因</th>
                      <th className="px-4 py-3">审核说明</th>
                      <th className="px-4 py-3">申请时间</th>
                      <th className="px-4 py-3">完成时间</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-orange-100/60">
                    {refunds.map((row) => (
                      <tr key={row.id} className="transition hover:bg-white/70">
                        <td className="px-4 py-3 font-medium text-slate-900">{row.refundNo}</td>
                        <td className="px-4 py-3">
                          <Link href={`/account/orders/${row.orderNo}`} className="text-orange-600 hover:underline">
                            {row.orderNo}
                          </Link>
                        </td>
                        <td className="px-4 py-3">{formatMoney(row.requestedAmount, row.currency)}</td>
                        <td className="px-4 py-3">
                          {row.approvedAmount == null ? "-" : formatMoney(row.approvedAmount, row.currency)}
                        </td>
                        <td className="px-4 py-3">
                          {REFUND_STATUS_LABELS[row.status as keyof typeof REFUND_STATUS_LABELS] ?? row.status}
                        </td>
                        <td className="px-4 py-3">{row.reasonDetail || row.reasonCode}</td>
                        <td className="px-4 py-3">{row.reviewNote || "-"}</td>
                        <td className="px-4 py-3 text-slate-600">{formatDate(row.createdAt)}</td>
                        <td className="px-4 py-3 text-slate-600">{formatDate(row.completedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString("zh-CN", { hour12: false }) : "-";
}
