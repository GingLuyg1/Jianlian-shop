"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  AlertCircle,
  ArrowUpRight,
  Clock,
  ReceiptText,
  TrendingDown,
  TrendingUp,
  WalletCards,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import EcoTransferOutModal, { prefetchEcoTransferStatus } from "@/components/eco-transfer/EcoTransferOutModal";
import { useAccountEmail } from "@/components/account/AccountEmailContext";
import AccountMembership from "@/components/account/AccountMembership";
import glass from "@/components/account/AccountGlass.module.css";
import styles from "@/components/account/AccountCenter.module.css";

type ProfileView = {
  email: string | null;
  createdAt: string | null;
  balance: number;
};

type OrderView = {
  id: string;
  orderNo: string;
  status: string;
  paymentStatus: string;
  totalAmount: number;
  createdAt: string | null;
};

type RechargeView = {
  rechargeNo: string;
  channelName: string;
  currency: string;
  requestedAmount: number;
  creditedAmount: number;
  status: string;
  createdAt: string | null;
  paidAt: string | null;
};

type BalanceTransactionView = {
  transactionNo: string;
  businessType: string;
  businessId: string;
  direction: "credit" | "debit";
  amount: number;
  balanceBefore: number | null;
  balanceAfter: number | null;
  currency: string;
  status: string;
  remark: string | null;
  subtype: string | null;
  orderId: string | null;
  orderNo: string | null;
  receivedUsdt: string | null;
  expectedUsdt: string | null;
  shortfallUsdt: string | null;
  exchangeRate: string | null;
  txHashSummary: string | null;
  createdAt: string | null;
};

type AccountAssetsResponse = {
  profile: ProfileView;
  orders: OrderView[];
  recentRecharges: RechargeView[];
  recentBalanceTransactions: BalanceTransactionView[];
  summary: {
    availableBalance: number;
    frozenBalance: number | null;
    totalRecharge: number;
    totalSpend: number;
    orderCount: number;
  };
  diagnostics: {
    profileError?: string | null;
    orderError?: string | null;
    rechargeError?: string | null;
    balanceTransactionError?: string | null;
    balanceTransactionsReady: boolean;
  };
};

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("zh-CN", {
        hour12: false,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
}

function formatMoney(value: number, currency = "CNY") {
  const amount = Number(value || 0).toFixed(currency === "USDT" ? 6 : 2);
  return currency === "USDT" ? `${amount} USDT` : `¥${amount}`;
}

let cachedAccountAssets: { email: string; data: AccountAssetsResponse } | null = null;

export default function AccountOverviewPage() {
  const email = useAccountEmail();
  const initialCached = email && cachedAccountAssets?.email === email ? cachedAccountAssets.data : null;
  const [data, setData] = useState<AccountAssetsResponse | null>(() => initialCached);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(() => !initialCached);
  const [ecoModalOpen, setEcoModalOpen] = useState(false);

  useEffect(() => {
    if (!email) {
      cachedAccountAssets = null;
      setData(null);
      return;
    }
    if (cachedAccountAssets && cachedAccountAssets.email !== email) {
      cachedAccountAssets = null;
      setData(null);
      setLoading(true);
    }
  }, [email]);

  const loadOverview = useCallback(async () => {
    const hasFreshCache = Boolean(email && cachedAccountAssets?.email === email);
    if (!hasFreshCache) setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/account/assets", { cache: "no-store" });
      const result = (await response.json().catch(() => null)) as AccountAssetsResponse & { error?: string };
      if (!response.ok) throw new Error(result?.error ?? "账户资产加载失败，请稍后重试");
      const ownerEmail = result?.profile?.email || email || "";
      if (ownerEmail) {
        cachedAccountAssets = { email: ownerEmail, data: result };
      }
      setData(result);
    } catch (loadError) {
      setError(getClientErrorMessage(loadError, "账户资产加载失败，请稍后重试"));
    } finally {
      setLoading(false);
    }
  }, [email]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const diagnostics = data?.diagnostics;

  return (
    <div data-account-page="/account" data-account-ready={!loading && !error && Boolean(data)} aria-busy={loading} className={`${styles.page} flex min-h-0 flex-col gap-2.5 md:overflow-hidden md:h-full`}>
      <Card className={`${glass.surface} ${styles.panel} shrink-0 overflow-hidden`}>
        <CardHeader className={`${glass.hero} ${styles.pageHeader} !mb-0 flex flex-row items-center justify-between gap-3 !space-y-0 !px-5 !py-3.5`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`${glass.icon} ${styles.sectionIcon} !h-9 !w-9`}><WalletCards className="h-[18px] w-[18px]" strokeWidth={1.6} aria-hidden="true" /></span>
            <div>
            <CardTitle className="text-base">账号资料</CardTitle>
            <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">
              账户余额、基础资料与可用服务。
            </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="account-eco-transfer-out-btn"
            onMouseEnter={() => void prefetchEcoTransferStatus("weavetok")}
            onFocus={() => void prefetchEcoTransferStatus("weavetok")}
            onClick={() => setEcoModalOpen(true)}
            className="h-9 shrink-0 rounded-xl border-orange-200/90 bg-white/80 px-3 text-xs font-semibold text-[#9A3412] hover:bg-orange-50"
          >
            <ArrowUpRight className="mr-1 h-3.5 w-3.5" />
            生态转出
          </Button>

        </CardHeader>
        <CardContent className="space-y-3 px-5 pb-4 pt-3">
          {error ? (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">{error}</span><button type="button" className="shrink-0 underline underline-offset-4" onClick={() => void loadOverview()}>重试</button>
            </div>
          ) : null}
          {diagnostics?.balanceTransactionError ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
              余额流水暂不可用：{diagnostics.balanceTransactionError}
            </div>
          ) : null}
          <div className={`${styles.overviewStats} !gap-3`}>
            <section className={`${styles.balanceHero} !gap-3 !rounded-[18px] !p-4`} aria-label="账户余额">
              <div className="relative z-10">
                <div className="mb-1.5 flex items-center gap-2 text-sm text-[#967352]"><WalletCards className="h-4 w-4" aria-hidden="true" />当前余额</div>
                {loading ? <div className="h-10 w-40 animate-pulse rounded-lg bg-white/70 motion-reduce:animate-none" /> : <p className={`${styles.balanceValue} !text-[clamp(26px,2.4vw,34px)]`}>{data ? formatMoney(data.profile.balance) : "/"}</p>}
              </div>
              <dl className={`${styles.balanceDetails} !pt-3`}>
                <div className="min-w-0"><dt className="text-[13px] leading-5 text-slate-500">可用余额</dt><dd className="mt-1 break-words text-base font-semibold text-slate-800">{loading || !data ? "/" : formatMoney(data.summary.availableBalance)}</dd></div>
                <div className="min-w-0"><dt className="text-[13px] leading-5 text-slate-500">冻结余额</dt><dd className="mt-1 break-words text-sm font-medium text-slate-600">{loading ? "/" : formatMoney(data?.summary.frozenBalance ?? 0)}</dd></div>
              </dl>
            </section>
            <div className={`${styles.metricGrid} !gap-3`}>
              <InfoCard icon={TrendingUp} label="累计充值" value={data ? formatMoney(data.summary.totalRecharge) : "/"} loading={loading} />
              <InfoCard icon={TrendingDown} label="累计消费" value={data ? formatMoney(data.summary.totalSpend) : "/"} loading={loading} />
              <Link href="/account/orders" className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-label="查看我的订单">
                <InfoCard icon={ReceiptText} label="订单数量" value={data ? String(data.summary.orderCount) : "/"} loading={loading} />
              </Link>
              <InfoCard icon={Clock} label="注册时间" value={formatDate(data?.profile.createdAt)} loading={loading} />
            </div>
          </div>
        </CardContent>
      </Card>

      <AccountMembership totalSpend={data?.summary.totalSpend ?? null} loading={loading} />

      <EcoTransferOutModal
        open={ecoModalOpen}
        onOpenChange={setEcoModalOpen}
        defaultFundSource="paid_balance"
        onCompleted={() => void loadOverview()}
      />
    </div>
  );
}

function InfoCard({
  icon: Icon,
  label,
  loading,
  value,
}: {
  icon: LucideIcon;
  label: string;
  loading: boolean;
  value: string;
}) {
  return (
    <div className={`${glass.inset} ${styles.stat} !rounded-2xl !px-4 !py-3`}>
      <div className="flex items-center gap-2 text-[13px] leading-5 text-muted-foreground">
        <Icon className="h-4 w-4 text-primary" />
        {label}
      </div>
      {loading ? (
        <div className="mt-1.5 h-5 w-24 animate-pulse rounded bg-slate-100" />
      ) : (
        <div className="mt-1 break-words text-xs font-semibold leading-snug text-slate-950 sm:truncate sm:text-base" title={value}>{value || "—"}</div>
      )}
    </div>
  );
}

function getClientErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}
