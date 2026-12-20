"use client";

import { useEffect, useRef, useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { balanceRechargeChannel, meaningfulBalanceRemark } from "@/lib/account/record-presentation";
import type { RechargeRecord } from "@/lib/payments/recharge-utils";
import RechargeEmptyState from "@/components/account/RechargeEmptyState";
import RecordLoginState from "@/components/account/RecordLoginState";
import RecordLoadingPlaceholder from "@/components/account/RecordLoadingPlaceholder";
import { accountRecordPreload, AccountRecordsError } from "@/lib/account/record-preload";
import { useAccountRecordIdentity } from "@/hooks/use-account-record-identity";
import { cn } from "@/lib/utils";

type Transaction = {
  transactionNo: string;
  businessType: string;
  businessId: string;
  direction: "credit" | "debit";
  amount: number;
  currency: string;
  balanceBefore: number | null;
  balanceAfter: number | null;
  status: string;
  remark: string | null;
  subtype: string | null;
  createdAt: string | null;
  channelName?: string | null;
  channelCode?: string | null;
};

const types: Record<string, string> = {
  account_recharge: "充值入账",
  order_payment: "订单消费",
  admin_adjustment: "管理员调整",
  refund: "订单退款",
  promotion: "推广收益",
  eco_transfer_out: "生态余额转出",
  eco_transfer_refund: "生态转出退回",
  system: "系统处理",
};

const statuses: Record<string, string> = {
  completed: "已完成",
  pending: "处理中",
  processing: "处理中",
  failed: "失败",
  cancelled: "已取消",
  rejected: "已拒绝",
  success: "已成功",
};

function statusBadgeClass(status: string): string {
  switch (status) {
    case "completed":
    case "success":
      return "border-emerald-200/90 bg-emerald-50 text-emerald-700";
    case "pending":
    case "processing":
      return "border-amber-200/90 bg-amber-50 text-amber-800";
    case "failed":
    case "rejected":
      return "border-rose-200/90 bg-rose-50 text-rose-700";
    default:
      return "border-[#e5d8cb] bg-[#f6f0e9] text-[#8A7768]";
  }
}

function money(value: number, currency: string) {
  return currency === "USDT" ? `${Number(value).toFixed(4)} USDT` : `¥${Number(value).toFixed(2)}`;
}

async function copyProductName(fullName: string) {
  try {
    await navigator.clipboard.writeText(fullName);
    toast.success("商品名称已复制");
  } catch {
    toast.error("复制失败，请手动复制商品名称");
  }
}

function BalanceRemark({ value }: { value: string | null }) {
  const text = meaningfulBalanceRemark(value);
  if (!text) return null;
  return (
    <p className="mt-2.5 whitespace-pre-line break-words border-t border-[#f0e4d8]/85 pt-2 text-[11px] leading-5 text-[#8E7866]">
      {text}
    </p>
  );
}

export default function BalanceTransactionRecords() {
  const identity = useAccountRecordIdentity();
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Transaction[]>(() => accountRecordPreload.peek<Transaction>("balance", 1)?.data ?? []);
  const [count, setCount] = useState(() => accountRecordPreload.peek("balance", 1)?.count ?? 0);
  const [loading, setLoading] = useState(() => !accountRecordPreload.peek("balance", 1));
  const loadingCount = accountRecordPreload.countHint("balance", page);
  const [viewKey, setViewKey] = useState(() => accountRecordPreload.peek("balance", 1) ? `${accountRecordPreload.getSnapshot().epoch}:1` : "");
  const ownerMatches = viewKey === `${identity.epoch}:${page}`;
  const requestId = useRef(0);
  const forceReload = useRef(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [productNames, setProductNames] = useState<Record<string, string>>({});
  const [namesLoading, setNamesLoading] = useState(false);

  useEffect(() => {
    if (identity.status !== "signed-in" || !ownerMatches) {
      setProductNames({});
      setNamesLoading(false);
      return;
    }
    const purchases = rows.filter((item) => item.businessType === "order_payment");
    if (!purchases.length) {
      setProductNames({});
      setNamesLoading(false);
      return;
    }
    let mounted = true;
    setProductNames({});
    setNamesLoading(true);
    // Existing authenticated GET only. Bound the lookup to one order page;
    // never scan all history or make a request for each transaction.
    void accountRecordPreload
      .loadOrderProductNames(purchases.map((item) => item.businessId))
      .then((result) => {
        if (!mounted) return;
        const names: Record<string, string> = {};
        for (const item of purchases) {
          const title = result[item.businessId];
          if (title) names[item.transactionNo] = title;
        }
        setProductNames(names);
      })
      .catch(() => {
        /* The transaction remains usable when order lookup fails. */
      })
      .finally(() => {
        if (mounted) setNamesLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [rows, identity.epoch, identity.status, ownerMatches]);

  useEffect(() => {
    const currentRequest = ++requestId.current;
    if (identity.status !== "signed-in") return;
    const epoch = identity.epoch;
    const nextKey = `${epoch}:${page}`;
    const force = forceReload.current;
    forceReload.current = false;
    const cached = !force && accountRecordPreload.peek<Transaction>("balance", page);
    if (cached) {
      setRows(cached.data);
      setCount(cached.count);
      setViewKey(nextKey);
      setLoading(false);
      setError("");
      return;
    }
    let mounted = true;
    const isCurrent = () =>
      mounted && currentRequest === requestId.current && accountRecordPreload.getSnapshot().epoch === epoch;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const result = await accountRecordPreload.load<Transaction>("balance", page, force);
        if (!isCurrent()) return;
        setRows(result.data);
        setCount(result.count);
        setViewKey(nextKey);
      } catch (cause) {
        if (!isCurrent()) return;
        setRows([]);
        setCount(0);
        setViewKey(nextKey);
        setError(
          cause instanceof AccountRecordsError && cause.status === 503
            ? "资金变动记录服务暂不可用，请稍后重试。"
            : cause instanceof Error
              ? cause.message
              : "资金变动记录加载失败，请重试。"
        );
      } finally {
        if (isCurrent()) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [page, retry, identity.epoch, identity.status]);

  useEffect(() => {
    const revalidate = () => {
      if (
        document.visibilityState === "visible" &&
        identity.status === "signed-in" &&
        !accountRecordPreload.peek("balance", page)
      ) {
        setRetry((value) => value + 1);
      }
    };
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, [identity.status, page]);

  const pages = Math.max(1, Math.ceil(count / 10));
  if (identity.status === "anonymous") return <RecordLoginState variant="balance" />;
  if (identity.status === "checking" || !ownerMatches) {
    return (
      <div className="mt-4 flex min-w-0 flex-1 flex-col">
        <RecordLoadingPlaceholder count={loadingCount} label="资金变动记录加载中" />
      </div>
    );
  }

  return (
    <div className="mt-4 flex min-w-0 flex-1 flex-col md:min-h-0" aria-busy={loading}>
      <div className="flex min-w-0 flex-1 flex-col md:min-h-0 md:overflow-y-auto">
        {loading ? (
          <RecordLoadingPlaceholder count={loadingCount} label="资金变动记录加载中" />
        ) : error ? (
          <div role="alert" className="rounded-2xl border border-red-200 bg-red-50/90 p-4 text-sm text-red-600">
            <p>{error}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => {
                  forceReload.current = true;
                  setRetry((value) => value + 1);
                }}
              >
                重试
              </Button>
            </div>
          </div>
        ) : rows.length === 0 ? (
          <RechargeEmptyState variant="balance" title="暂无资金变动记录" />
        ) : (
          <div className="space-y-3">
            {rows.map((item) => {
              const titleText =
                item.subtype === "bep20_underpayment_wallet_credit"
                  ? "BEP20 欠额转余额"
                  : types[item.businessType] ?? item.businessType;
              const rechargeChannelText =
                item.businessType === "account_recharge"
                  ? balanceRechargeChannel(
                      item,
                      accountRecordPreload
                        .peek<RechargeRecord>("recharges", 1)
                        ?.data.find((record) => record.rechargeNo === item.businessId)?.channelName
                    )
                  : null;
              const subtitleText =
                rechargeChannelText ||
                (item.businessType === "order_payment"
                  ? "余额支付订单"
                  : item.businessType === "refund"
                    ? "售后退回余额"
                    : item.businessType === "promotion"
                      ? "返佣结算入账"
                      : "账户资金流水");
              const formattedTime = item.createdAt
                ? new Date(item.createdAt).toLocaleString("zh-CN", { hour12: false })
                : "—";

              return (
                <article
                  key={item.transactionNo}
                  className="min-w-0 rounded-2xl border border-transparent bg-white/86 p-3.5 text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_6px_18px_-14px_rgba(91,62,38,0.22)] transition-colors hover:border-[#dfbe9e] hover:bg-white"
                >
                  {/* 顶行：与「充值记录」完全同款的标题 + 状态胶囊 */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12.5px] font-bold text-[#1C1917]">{titleText}</span>
                    <span
                      className={cn(
                        "shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold",
                        statusBadgeClass(item.status)
                      )}
                    >
                      {statuses[item.status] ?? item.status}
                    </span>
                  </div>

                  {/* 中间暖杏内嵌摘要盒（与「充值记录」同款结构） */}
                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-[#f0e4d8] bg-[#FAF6F0]/85 px-3 py-2">
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-semibold text-[#5C4B3E]">{subtitleText}</div>
                      <div className="mt-0.5 font-mono text-[10.5px] text-[#8E7866]">{formattedTime}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div
                        className={cn(
                          "whitespace-nowrap font-mono text-sm font-extrabold tabular-nums",
                          item.direction === "credit" ? "text-emerald-600" : "text-[#C24D18]"
                        )}
                      >
                        {item.direction === "credit" ? "+" : "-"}
                        {money(item.amount, item.currency)}
                      </div>
                      {item.balanceBefore != null || item.balanceAfter != null ? (
                        <div className="mt-0.5 font-mono text-[10.5px] text-[#8E7866]">
                          余额 {item.balanceBefore == null ? "—" : money(item.balanceBefore, item.currency)} →{" "}
                          {item.balanceAfter == null ? "—" : money(item.balanceAfter, item.currency)}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {item.businessType === "order_payment" ? (
                    <div
                      data-testid="balance-product-block"
                      className="mt-2.5 min-w-0 rounded-xl border border-[#f0e4d8]/85 bg-white/75 px-3 py-2"
                    >
                      <div className="mb-0.5 text-[10.5px] font-medium text-[#9A8472]">商品名称</div>
                      <div className="flex h-6 min-w-0 items-center gap-2 overflow-hidden">
                        <span
                          data-testid="balance-product-name"
                          title={productNames[item.transactionNo] ?? (namesLoading ? "读取中…" : "商品名称暂不可用")}
                          className="block min-w-0 flex-1 truncate text-[11.5px] font-medium leading-6 text-[#3D2E24]"
                        >
                          {productNames[item.transactionNo] ?? (namesLoading ? "读取中…" : "商品名称暂不可用")}
                        </span>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6 shrink-0 p-0 text-[#a18b77] hover:bg-[#FAF4EC] hover:text-[#C24D18]"
                          aria-label="复制完整商品名称"
                          title="复制完整商品名称"
                          disabled={!productNames[item.transactionNo]}
                          onClick={() => void copyProductName(productNames[item.transactionNo])}
                        >
                          <Copy className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  <BalanceRemark value={item.remark} />
                </article>
              );
            })}
          </div>
        )}
      </div>

      {!loading && !error && count > 10 ? (
        <div className="mt-3 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#ead8c8]/70 pt-3 text-xs text-[#7A685B]">
          <span className="font-medium">共 {count} 条</span>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              className="h-7 rounded-full border-[#e3d0be] bg-white/80 px-3 text-[11px] font-semibold text-[#3D2E24] hover:bg-white"
              disabled={page <= 1}
              onClick={() => setPage((value) => value - 1)}
            >
              上一页
            </Button>
            <span className="px-1.5 font-mono text-[11px] font-bold tabular-nums text-[#5C4B3E]">
              {page} / {pages}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-7 rounded-full border-[#e3d0be] bg-white/80 px-3 text-[11px] font-semibold text-[#3D2E24] hover:bg-white"
              disabled={page >= pages}
              onClick={() => setPage((value) => value + 1)}
            >
              下一页
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
