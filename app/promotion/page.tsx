"use client";

import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRightLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  CreditCard,
  Gift,
  Headphones,
  Link2,
  Loader2,
  MessageSquareQuote,
  Percent,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import PublicLayout from "@/components/layout/PublicLayout";
import { publicMainPanelHeightClassName } from "@/components/layout/public-content";
import PromotionPosterCarousel from "@/components/promotion/PromotionPosterCarousel";
import { usePublicAuthProfile } from "@/components/auth/AuthProfileProvider";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { setRouteDocumentTitle } from "@/lib/navigation/document-title";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { buildPromotionShortUrl, PROMOTION_MIN_TRANSFER_AMOUNT } from "@/lib/promotion";
import { safeSessionStorageGet, safeSessionStorageRemove, safeSessionStorageSet } from "@/lib/browser/safe-storage";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import glass from "@/components/account/AccountGlass.module.css";

const PAGE_SIZE = 10;

// Tab-memory + sessionStorage snapshot cache keyed by signed-in userId so entering/returning to /promotion renders immediately.
const promotionSnapshotCache = new Map<string, ReferralResponse>();
const PROMOTION_SNAPSHOT_STORAGE_PREFIX = "jianlian_promotion_snapshot_v1:";

function readPromotionSnapshot(userId: string | null): ReferralResponse | null {
  if (!userId) return null;
  const mem = promotionSnapshotCache.get(userId);
  if (mem) return mem;
  try {
    const raw = safeSessionStorageGet(`${PROMOTION_SNAPSHOT_STORAGE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ReferralResponse | null;
    if (!parsed || typeof parsed !== "object" || typeof parsed.inviteCode !== "string") return null;
    promotionSnapshotCache.set(userId, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function writePromotionSnapshot(userId: string, payload: ReferralResponse) {
  promotionSnapshotCache.set(userId, payload);
  try {
    safeSessionStorageSet(`${PROMOTION_SNAPSHOT_STORAGE_PREFIX}${userId}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors.
  }
}

function clearPromotionSnapshot(userId: string) {
  promotionSnapshotCache.delete(userId);
  safeSessionStorageRemove(`${PROMOTION_SNAPSHOT_STORAGE_PREFIX}${userId}`);
}

type ReferralStatus = "pending" | "available" | "withdrawn" | "cancelled";

type NullableStat = {
  value: number | null;
  error?: string;
};

type ReferralRecord = {
  id: string;
  sourceType?: "order" | "recharge";
  referredUser: string;
  orderNo: string;
  paidAt: string | null;
  orderAmount: number;
  commissionRate: number;
  commissionAmount: number;
  status: ReferralStatus;
  availableAt?: string | null;
};

type TransferRecord = {
  id: string;
  transactionNo: string;
  amount: number;
  balanceAfter: number | null;
  status: string;
  remark: string;
  createdAt: string | null;
};

type ReferralResponse = {
  inviteCode: string;
  userEmail?: string;
  promotionEnabled?: boolean;
  rechargeCommissionEnabled?: boolean;
  commissionRate: number;
  rechargeCommissionRate?: number;
  minWithdrawAmount: number;
  updatedAt: string;
  stats: {
    visits: NullableStat;
    registrations: NullableStat;
    referrals: NullableStat;
    flaggedRegistrations?: number;
    registrationRate: { value: string | null; error?: string };
    totalCommission: number | null;
    availableCommission: number | null;
    pendingCommission?: number | null;
    withdrawnCommission?: number | null;
    qualifiedOrderCount?: number;
    qualifiedOrderAmount?: number;
    commissionError?: string;
  };
  records: ReferralRecord[];
  transfers?: TransferRecord[];
  recordError?: string;
  count: number;
  page: number;
  pageSize: number;
  error?: string;
};

const statusLabels: Record<ReferralStatus, string> = {
  pending: "冻结待结算",
  available: "可转余额",
  withdrawn: "已转余额",
  cancelled: "已取消",
};

const statusStyles: Record<ReferralStatus, string> = {
  pending: "bg-amber-50 text-amber-700 ring-amber-200/80",
  available: "bg-emerald-50 text-emerald-700 ring-emerald-200/80",
  withdrawn: "bg-blue-50 text-blue-700 ring-blue-200/80",
  cancelled: "bg-slate-100 text-slate-500 ring-slate-200",
};

function formatMoney(value: number | null | undefined) {
  const amount = Number(value ?? 0);
  return `¥${amount.toFixed(2)}`;
}

function formatDateTime(value: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function getPromotionOrigin() {
  return "https://www.jianlian.shop";
}

function getErrorMessage(error: unknown, fallback = "推广数据读取失败，请稍后重试") {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}

function InfoTile({ label, value }: { label: string; value: string }) {
  return (
    <div className={cn(glass.inset, "flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5")}>
      <span className="text-xs text-slate-500">{label}</span>
      <span className="text-sm font-bold text-slate-900">{value}</span>
    </div>
  );
}

function MetricTile({
  label,
  value,
  icon: Icon,
  highlight = false,
}: {
  label: string;
  value: string | number;
  icon: LucideIcon;
  highlight?: boolean;
}) {
  return (
    <div className={cn(glass.inset, "flex flex-col justify-between rounded-xl px-3 py-2.5 transition-colors hover:bg-white/95")}>
      <div className="flex items-center justify-between gap-1.5">
        <span className="truncate text-[11px] font-medium text-slate-500">{label}</span>
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-orange-100/75 text-primary">
          <Icon className="h-3 w-3" />
        </span>
      </div>
      <div
        className={cn(
          "mt-1.5 truncate text-base font-bold tabular-nums text-slate-950 sm:text-lg",
          highlight && "text-primary"
        )}
      >
        {value}
      </div>
    </div>
  );
}

export default function PromotionPage() {
  const { isMobile } = useMobileStorefront();
  return (
    <PublicLayout
      mobileNavigationUntilLg
      contentClassName={cn("max-w-none px-4 py-3 md:px-6", isMobile && "!px-3 !py-2.5")}
    >
      <PromotionPageContent />
    </PublicLayout>
  );
}

function PromotionPageContent() {
  const { isMobile } = useMobileStorefront();
  const { user: rawUser, profile, authReady } = usePublicAuthProfile();
  const signedInUser = rawUser && !isGuestAuthUser(rawUser) ? rawUser : null;
  const authStatus: "checking" | "anonymous" | "signed-in" = !authReady
    ? "checking"
    : signedInUser
    ? "signed-in"
    : "anonymous";
  const currentUserId = signedInUser?.id ?? null;

  const [storedState, setStoredState] = useState<{ userId: string | null; data: ReferralResponse | null }>(() => {
    const initialUserId = rawUser && !isGuestAuthUser(rawUser) ? rawUser.id : null;
    const cached = readPromotionSnapshot(initialUserId);
    return { userId: initialUserId, data: cached };
  });
  const [page, setPage] = useState(1);
  const [requestLoading, setLoading] = useState(() => {
    if (!authReady) return true;
    const initialUserId = rawUser && !isGuestAuthUser(rawUser) ? rawUser.id : null;
    return initialUserId ? !readPromotionSnapshot(initialUserId) : false;
  });
  const data = currentUserId && storedState.userId === currentUserId ? storedState.data : null;
  const loading = authStatus === "checking" || (authStatus === "signed-in" && !data && requestLoading);
  const activeRequest = useRef<{ page: number; userId: string; controller: AbortController; promise?: Promise<void> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"" | "link" | "code" | "pitch">("");

  // Transfer-to-balance modal state
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferring, setTransferring] = useState(false);

  // Records tabs & filters
  const [recordTab, setRecordTab] = useState<"commissions" | "transfers">("commissions");
  const {
    containerRef: recordTabsRef,
    setItemRef: setRecordTabRef,
    indicator: recordTabIndicator,
  } = useSlidingIndicator<"commissions" | "transfers">(recordTab);
  const [statusFilter, setStatusFilter] = useState<"all" | ReferralStatus>("all");
  const [searchKeyword, setSearchKeyword] = useState("");

  useEffect(() => {
    setRouteDocumentTitle("推广中心 | Jianlian Shop");
  }, []);

  const loadPromotionData = useCallback(
    async (targetPage = page, force = false) => {
      if (authStatus === "checking") {
        setLoading(true);
        return;
      }
      if (authStatus === "anonymous" || !currentUserId) {
        activeRequest.current?.controller.abort();
        activeRequest.current = null;
        setStoredState({ userId: null, data: null });
        setError("请先登录账户后查看您的专属推广短链、海报与返佣记录");
        setLoading(false);
        return;
      }

      if (
        !force &&
        activeRequest.current?.page === targetPage &&
        activeRequest.current.userId === currentUserId &&
        activeRequest.current.promise
      ) {
        return activeRequest.current.promise;
      }

      const cached = targetPage === 1 ? readPromotionSnapshot(currentUserId) : null;
      if (cached) {
        setStoredState((prev) => (prev.userId === currentUserId && prev.data ? prev : { userId: currentUserId, data: cached }));
      }

      activeRequest.current?.controller.abort();
      const controller = new AbortController();
      const entry: { page: number; userId: string; controller: AbortController; promise?: Promise<void> } = {
        page: targetPage,
        userId: currentUserId,
        controller,
      };
      activeRequest.current = entry;
      setLoading(true);
      setError(null);

      const promise = (async () => {
        const timeoutId = window.setTimeout(() => controller.abort(), 12000);
        try {
          const params = new URLSearchParams({
            page: String(targetPage),
            pageSize: String(PAGE_SIZE),
          });
          const res = await fetch(`/api/referrals?${params.toString()}`, {
            cache: "no-store",
            credentials: "same-origin",
            signal: controller.signal,
          });
          const payload = (await res.json().catch(() => null)) as ReferralResponse | null;
          if (controller.signal.aborted || activeRequest.current !== entry) return;
          if (res.status === 401) {
            clearPromotionSnapshot(currentUserId);
            setStoredState({ userId: null, data: null });
            setError("登录状态已过期，请刷新或重新登录后查看推广数据");
            return;
          }
          if (!res.ok || !payload) {
            setError(payload?.error || "推广数据读取失败，请稍后重试");
            return;
          }
          if (targetPage === 1) {
            writePromotionSnapshot(currentUserId, payload);
          }
          setStoredState({ userId: currentUserId, data: payload });
          setError(null);
        } catch (err) {
          if (activeRequest.current !== entry) return;
          if (controller.signal.aborted) {
            setError("推广数据响应超时，请点击重试");
            return;
          }
          setError(getErrorMessage(err));
        } finally {
          window.clearTimeout(timeoutId);
          if (activeRequest.current === entry) {
            setLoading(false);
            entry.promise = undefined;
          }
        }
      })();

      entry.promise = promise;
      return promise;
    },
    [authStatus, currentUserId, page]
  );

  useEffect(() => {
    void loadPromotionData(page);
  }, [loadPromotionData, page]);

  const inviteCode = data?.inviteCode?.trim() || (authStatus === "signed-in" ? profile?.invite_code?.trim() || "" : "");
  const inviteUrl = inviteCode ? buildPromotionShortUrl(inviteCode, getPromotionOrigin()) : "";
  const sharePitch = inviteUrl
    ? `「Jianlian.shop」跨境数字资源一站式平台，涵盖 AI 订阅、数字 / 社媒账号与国际 SIM 卡，我的专属链接注册：${inviteUrl}`
    : "";
  const inviteUrlPlaceholder =
    authStatus === "anonymous"
      ? "登录后自动生成您的专属推广短链"
      : error
      ? "专属推广短链同步失败，请点击重试"
      : "正在同步您的专属推广短链…";
  const sharePitchPlaceholder =
    authStatus === "anonymous"
      ? "登录后将自动生成包含您专属短链的推广话术，一键复制即可搭配左侧二维码海报转发至微信群、朋友圈或社群。"
      : error
      ? "推广话术暂未同步完成，请点击上方重试按钮刷新。"
      : "正在为您生成专属推广话术，请稍候…";
  const flaggedRegistrations = Number(data?.stats?.flaggedRegistrations ?? 0);
  const totalCommission = Number(data?.stats?.totalCommission ?? 0);
  const availableCommission = Number(data?.stats?.availableCommission ?? 0);
  const pendingCommission = Number(data?.stats?.pendingCommission ?? 0);
  const withdrawnCommission = Number(data?.stats?.withdrawnCommission ?? 0);
  const minTransferAmount = Number(data?.minWithdrawAmount ?? PROMOTION_MIN_TRANSFER_AMOUNT) || PROMOTION_MIN_TRANSFER_AMOUNT;
  const progressPct = Math.min(100, Math.round((availableCommission / Math.max(0.01, minTransferAmount)) * 100));
  const shortfallAmount = Math.max(0, minTransferAmount - availableCommission);
  const canTransfer = availableCommission >= minTransferAmount && availableCommission > 0;
  const totalPages = Math.max(1, Math.ceil(Number(data?.count ?? 0) / PAGE_SIZE));

  const copyText = async (value: string, key: "link" | "code" | "pitch", label: string) => {
    if (!value) {
      toast.error("请先登录后获取专属邀请信息");
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success(`${label}已复制`);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? "" : curr)), 2000);
    } catch {
      toast.error("复制失败，请手动选中复制");
    }
  };

  const handleTransferToBalance = async () => {
    if (transferring || !canTransfer) return;
    setTransferring(true);
    try {
      const res = await fetch("/api/referrals/transfer-to-balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: `promo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        result?: { transferred_amount?: number; balance_after?: number };
      } | null;

      if (!res.ok || !payload?.ok) {
        toast.error(payload?.error || "转入余额失败，请稍后重试");
        return;
      }

      const transferred = Number(payload.result?.transferred_amount ?? availableCommission);
      toast.success(`已成功转入 ¥${transferred.toFixed(2)} 至您的本站账户余额`);
      setTransferModalOpen(false);
      await loadPromotionData(1, true);
    } catch {
      toast.error("网络异常，转入余额失败，请稍后重试");
    } finally {
      setTransferring(false);
    }
  };

  const filteredRecords = useMemo(() => {
    const list = data?.records ?? [];
    const q = searchKeyword.trim().toLowerCase();
    return list.filter((row) => {
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.referredUser.toLowerCase().includes(q) ||
        row.orderNo.toLowerCase().includes(q) ||
        statusLabels[row.status].includes(q)
      );
    });
  }, [data?.records, searchKeyword, statusFilter]);

  const filteredTransfers = useMemo(() => {
    const list = data?.transfers ?? [];
    const q = searchKeyword.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (row) =>
        row.transactionNo.toLowerCase().includes(q) ||
        row.remark.toLowerCase().includes(q)
    );
  }, [data?.transfers, searchKeyword]);

  return (
      <>
      <div
        data-testid="promotion-center-page"
        className={cn(
          "mx-auto flex w-full max-w-[1540px] flex-col gap-4 overflow-y-auto pb-8 sidebar-scroll",
          publicMainPanelHeightClassName,
          isMobile && "!h-auto !overflow-visible"
        )}
      >
        {/* 1. 顶部横幅与融合式佣金钱包 + 最低转入进度条（与图 1 区域合一，省出主区空间） */}
        <section
          data-testid="promotion-header-wallet-bar"
          className={cn(glass.surface, "flex flex-col gap-3.5 rounded-2xl p-4 sm:p-5")}
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex items-start gap-3 sm:items-center">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-sm">
                  <Gift className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-bold text-slate-950 sm:text-2xl">推广中心</h1>
                    <span className="rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-xs font-semibold text-primary">
                      商品 3% + 充值 3% 返佣
                    </span>
                    <span className="inline-flex rounded-full border border-emerald-200/80 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                      充值提佣已开放
                    </span>
                    <span className="hidden rounded-full border border-slate-200/80 bg-white/90 px-2.5 py-0.5 text-xs font-medium text-slate-600 xl:inline-flex">
                      海报原生含码 · 支持右键复制
                    </span>
                  </div>
                  <p className="mt-1.5 text-[13px] leading-6 text-slate-600 sm:text-sm">
                    分享专属短链或高清二维码海报邀请好友注册，好友充值账户余额或直接购买「数字 / 社媒账号」「国际 SIM 卡（不含 SIM 卡服务）」即享 3% 返佣；新产生佣金冻结 72 小时无退款后自动解冻，一键 0 手续费转入本站余额。
                  </p>
                </div>
              </div>
            </div>

            <div className="grid shrink-0 grid-cols-2 gap-2.5 sm:flex sm:items-stretch">
              <div className={cn(glass.inset, "flex min-w-[116px] flex-col justify-center rounded-xl px-3.5 py-2.5")}>
                <span className="text-xs font-medium text-slate-500">累计佣金</span>
                <span className="mt-1 text-lg font-bold tabular-nums text-slate-950 sm:text-xl">
                  {loading ? "--" : formatMoney(totalCommission)}
                </span>
              </div>

              <div className={cn(glass.inset, "hidden min-w-[108px] flex-col justify-center rounded-xl px-3.5 py-2.5 md:flex")}>
                <span className="text-xs font-medium text-slate-500">冻结待结算 (72h)</span>
                <span className="mt-1 text-lg font-bold tabular-nums text-slate-800 sm:text-xl">
                  {loading ? "--" : formatMoney(pendingCommission)}
                </span>
              </div>

              <div className={cn(glass.inset, "hidden min-w-[114px] flex-col justify-center rounded-xl px-3.5 py-2.5 xl:flex")}>
                <span className="text-xs font-medium text-slate-500">累计已转入</span>
                <span className="mt-1 text-lg font-bold tabular-nums text-slate-800 sm:text-xl">
                  {loading ? "--" : formatMoney(withdrawnCommission)}
                </span>
              </div>

              <div className={cn(glass.inset, "col-span-2 flex min-w-[228px] items-center justify-between gap-3 rounded-xl border-orange-200/80 px-3.5 py-2.5 sm:col-span-1")}>
                <div className="min-w-0">
                  <span className="block text-xs font-semibold text-primary">可转余额</span>
                  <span className="mt-1 block text-lg font-bold tabular-nums text-primary sm:text-xl">
                    {loading ? "--" : formatMoney(availableCommission)}
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setTransferModalOpen(true)}
                  disabled={authStatus !== "signed-in"}
                  className="h-9 shrink-0 rounded-xl px-3.5 text-[13px] font-semibold shadow-sm"
                >
                  <ArrowRightLeft className="mr-1.5 h-3.5 w-3.5" />
                  转入余额
                </Button>
              </div>
            </div>
          </div>

          {/* 与图 1 融合的佣金结算与转入进度条带 */}
          <div
            data-testid="promotion-merged-progress-strip"
            className="flex flex-col gap-2 rounded-xl border border-orange-200/75 bg-gradient-to-r from-[#fffaf3] via-white to-[#fff5e8] px-3.5 py-2.5 lg:flex-row lg:items-center lg:gap-4"
          >
            <div className="flex shrink-0 flex-wrap items-center gap-2 text-[13px]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <Wallet className="h-4 w-4 text-primary" />
                <span>最低转入余额门槛进度</span>
              </span>
              <span className="font-bold tabular-nums text-primary">
                {formatMoney(availableCommission)} / {formatMoney(minTransferAmount)} ({progressPct}%)
              </span>
            </div>

            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-orange-100/90">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#ea580c] to-[#fb923c] transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 text-xs text-slate-600 lg:justify-end">
              <span>
                {canTransfer
                  ? "已达门槛，可立即一键转入本站余额"
                  : `还差 ${formatMoney(shortfallAmount)} 即可转入（即时到账 · 0 手续费）`}
              </span>
              {canTransfer ? (
                <button
                  type="button"
                  onClick={() => setTransferModalOpen(true)}
                  className="font-semibold text-primary hover:underline"
                >
                  立即转入 →
                </button>
              ) : null}
            </div>
          </div>
        </section>

        {/* 未登录提示 / 错误提示 */}
        {authStatus === "anonymous" ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-200/80 bg-orange-50/85 px-4 py-3 text-sm text-slate-700 shadow-xs">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-primary" />
              <span>当前展示为示例预览海报，登录后将自动把您的专属邀请码嵌入 4 套高清海报并同步实时返佣明细。</span>
            </div>
            <div className="flex items-center gap-2">
              <Button asChild size="sm" variant="outline" className="h-8 rounded-lg bg-white text-xs">
                <Link href="/register?redirect=/promotion">立即注册</Link>
              </Button>
              <Button asChild size="sm" className="h-8 rounded-lg text-xs">
                <Link href="/login?redirect=/promotion">立即登录</Link>
              </Button>
            </div>
          </div>
        ) : error ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
            <span>{error}</span>
            <Button size="sm" variant="outline" className="h-7 bg-white text-xs" onClick={() => void loadPromotionData(page, true)}>
              重试
            </Button>
          </div>
        ) : null}

        {/* 2. 主工作区：左侧按视口高度等比例自适应的「专属二维码海报工作台」 | 右侧集成式「推广入口 + 佣金结算 + 流程规则」等高一体卡 */}
        <section
          style={
            {
              "--promo-poster-col": `clamp(368px, calc((100dvh - ${authStatus === "anonymous" ? 444 : 384}px) * 0.75 + 64px), 484px)`,
            } as CSSProperties
          }
          className="grid items-stretch gap-4 xl:grid-cols-[var(--promo-poster-col)_minmax(0,1fr)]"
        >
          {/* 左侧旗舰海报工作台 */}
          <div
            data-testid="promotion-poster-card"
            className={cn(glass.surface, "flex flex-col justify-between rounded-2xl p-3.5 sm:p-4")}
          >
            <PromotionPosterCarousel
              inviteUrl={inviteUrl}
              inviteCode={inviteCode}
              isPersonalized={authStatus === "signed-in" && Boolean(inviteCode)}
            />
          </div>

          {/* 右侧集成式旗舰工作台（推广短链 + 2×2 数据仪表 + 流程与规则，佣金进度已上移至顶栏融合区，布局更舒展） */}
          <div
            data-testid="promotion-integrated-workbench"
            className={cn(glass.surface, "flex min-w-0 flex-col gap-4 rounded-2xl p-4 sm:p-5")}
          >
            {/* 1. 顶部工作台标题与专属邀请码 */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-orange-100/80 pb-3.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-100 to-amber-50 text-primary ring-1 ring-orange-200/70">
                  <Link2 className="h-4.5 w-4.5" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-lg font-bold leading-tight text-slate-950">专属推广工作台</h2>
                  <p className="mt-0.5 truncate text-[13px] text-slate-600">固定唯一邀请码，短链与左侧 4 套二维码海报实时同步</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {inviteCode ? (
                  <button
                    type="button"
                    onClick={() => void copyText(inviteCode, "code", "专属邀请码")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50/90 px-3.5 py-1.5 text-[13px] font-semibold text-primary shadow-2xs transition hover:bg-orange-100 active:scale-[0.98]"
                  >
                    <span>邀请码：{inviteCode}</span>
                    {copiedKey === "code" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => openPublicSupport()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-orange-200/80 bg-white px-3.5 py-1.5 text-[13px] font-semibold text-slate-700 shadow-2xs transition hover:border-orange-300 hover:bg-orange-50 hover:text-primary active:scale-[0.98]"
                >
                  <Headphones className="h-3.5 w-3.5 text-primary" />
                  <span>定制素材联系客服</span>
                </button>
              </div>
            </div>

            {/* 2. 双翼 Bento 核心区：左侧（短链接 + 完整推广话术）| 右侧（2×2 数据仪表盘） */}
            <div className="grid gap-3.5 lg:grid-cols-[minmax(0,1.16fr)_minmax(0,0.84fr)]">
              {/* 左翼：专属短链接 + 完整可读推广话术 */}
              <div className="flex flex-col justify-between rounded-2xl border border-orange-200/75 bg-gradient-to-br from-white via-[#fffcf8] to-orange-50/45 p-4 shadow-2xs">
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2 text-sm font-semibold text-slate-800">
                    <span>专属推广短链</span>
                    <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-xs font-medium text-primary/90">
                      永久绑定推荐关系
                    </span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-orange-200/80 bg-white p-1.5 pl-3.5 shadow-2xs">
                    <div
                      data-testid="promotion-short-invite-url"
                      className={cn(
                        "min-w-0 flex-1 truncate font-mono text-[13px] font-medium",
                        inviteUrl ? "text-slate-800" : "font-sans text-slate-400"
                      )}
                      title={inviteUrl || inviteUrlPlaceholder}
                    >
                      {inviteUrl || (
                        <span className="inline-flex items-center gap-1.5">
                          {authStatus !== "anonymous" && !error ? (
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary/70" />
                          ) : null}
                          <span>{inviteUrlPlaceholder}</span>
                        </span>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void copyText(inviteUrl, "link", "专属推广短链")}
                      disabled={!inviteUrl}
                      className="h-9 shrink-0 rounded-lg px-4 text-[13px] font-semibold"
                    >
                      {copiedKey === "link" ? (
                        <>
                          <Check className="mr-1 h-3.5 w-3.5" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="mr-1 h-3.5 w-3.5" />
                          复制短链
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                <div className="mt-3.5 border-t border-dashed border-orange-200/75 pt-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                      <MessageSquareQuote className="h-4 w-4 text-primary" />
                      <span>快捷推广话术（搭配海报转发）</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyText(sharePitch, "pitch", "推广话术与短链")}
                      disabled={!sharePitch}
                      className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-white px-3 py-1.5 text-xs font-semibold text-primary shadow-2xs transition hover:bg-orange-50 disabled:opacity-50"
                    >
                      {copiedKey === "pitch" ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          <span>已复制话术</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>复制话术</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className={cn("mt-2 text-[13px] leading-6", sharePitch ? "text-slate-600" : "text-slate-400")} title={sharePitch || undefined}>
                    {sharePitch || sharePitchPlaceholder}
                  </p>
                </div>
              </div>

              {/* 右翼：2×2 饱满核心数据仪表盘 */}
              <div className="grid grid-cols-2 gap-3">
                {[
                  {
                    label: "邀请注册",
                    value: loading ? "--" : String(data?.stats?.registrations?.value ?? 0),
                    suffix: "人",
                    subNote: flaggedRegistrations > 0 ? `含关联拦截 ${flaggedRegistrations} 人` : "同 IP 自动风控校验",
                    icon: Users,
                    highlight: false,
                  },
                  {
                    label: "有效返佣笔数",
                    value: loading ? "--" : String(data?.stats?.qualifiedOrderCount ?? 0),
                    suffix: "笔",
                    subNote: "含有效商品与充值单",
                    icon: ShoppingBag,
                    highlight: false,
                  },
                  {
                    label: "有效计佣金额",
                    value: loading ? "--" : formatMoney(data?.stats?.qualifiedOrderAmount ?? 0),
                    suffix: "",
                    subNote: "自动核算实付本金",
                    icon: CreditCard,
                    highlight: false,
                  },
                  {
                    label: "固定返佣率",
                    value: "3.00%",
                    suffix: "",
                    subNote: "商品订单 + 账户充值",
                    icon: Percent,
                    highlight: true,
                  },
                ].map(({ label, value, suffix, subNote, icon: Icon, highlight }) => (
                  <div
                    key={label}
                    className={cn(
                      "flex flex-col justify-between rounded-2xl border p-4 shadow-2xs transition-colors",
                      highlight
                        ? "border-orange-200/90 bg-gradient-to-br from-orange-50/90 via-[#fff7ed] to-white"
                        : "border-orange-100/90 bg-white/90 hover:border-orange-200/80"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-slate-600">{label}</span>
                      <span
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                          highlight ? "bg-orange-100/90 text-primary" : "bg-orange-50 text-primary/80"
                        )}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-baseline gap-1">
                      <span
                        className={cn(
                          "text-2xl font-extrabold tracking-tight tabular-nums",
                          highlight ? "text-primary" : "text-slate-950"
                        )}
                      >
                        {value}
                      </span>
                      {suffix && !loading ? (
                        <span className="text-xs font-medium text-slate-400">{suffix}</span>
                      ) : null}
                    </div>
                    <div className="mt-1 truncate text-xs text-slate-500">{subNote}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* 3. 推广流程与返佣规则（字体放大、结构舒展，与左侧海报自然等高） */}
            <div className="flex flex-1 flex-col justify-between gap-3.5 rounded-2xl border border-orange-100/90 bg-white/90 p-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-100/80 text-primary">
                    <ShieldCheck className="h-4 w-4" />
                  </span>
                  <h3 className="text-base font-bold text-slate-950">推广流程与返佣规则</h3>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-lg border border-orange-200/80 bg-orange-50/75 px-2.5 py-0.5 font-semibold text-primary">
                    商品返佣 3%
                  </span>
                  <span className="rounded-lg border border-emerald-200/80 bg-emerald-50/85 px-2.5 py-0.5 font-semibold text-emerald-700">
                    充值提佣 3% · 已开放
                  </span>
                </div>
              </div>

              {/* 3 步流程卡片 */}
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  { step: "01", title: "分享海报或短链", desc: "右键复制含码海报或转发专属短链" },
                  { step: "02", title: "好友独立注册", desc: "系统自动绑定推广关系并校验 IP" },
                  { step: "03", title: "消费或充值返 3%", desc: "满额一键 0 手续费转入本站余额" },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="rounded-xl border border-orange-100/90 bg-gradient-to-br from-orange-50/60 to-white px-3.5 py-3"
                  >
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-primary/15 px-2 py-0.5 font-mono text-xs font-bold text-primary">
                        {item.step}
                      </span>
                      <span className="text-sm font-bold text-slate-900">{item.title}</span>
                    </div>
                    <p className="mt-1.5 text-xs leading-5 text-slate-600">{item.desc}</p>
                  </div>
                ))}
              </div>

              {/* 2×2 规则明细卡片 */}
              <ol className="grid gap-2.5 text-[13px] leading-6 text-slate-700 sm:grid-cols-2">
                <li className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/75 px-3.5 py-2.5">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-100 text-xs font-bold text-primary">1</span>
                  <span>每个注册账户拥有唯一固定邀请码与短链，好友通过短链或海报二维码注册后永久绑定推广关系。</span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/75 px-3.5 py-2.5">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-100 text-xs font-bold text-primary">2</span>
                  <span>返佣固定 <strong className="text-slate-950">3.00%</strong>，覆盖好友通过第三方渠道完成的<strong className="text-slate-950">「账户余额充值」</strong>，以及<strong className="text-slate-950">「数字 / 社媒账号」「国际 SIM 卡（不含 SIM 卡服务）」</strong>实付订单。</span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/75 px-3.5 py-2.5">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-100 text-xs font-bold text-primary">3</span>
                  <span>为避免重复套佣，好友使用<strong className="text-slate-950">「账户余额」</strong>支付的商品订单不再二次返佣；AI 会员直购、礼品卡 / 充值卡及 SIM 卡服务不计入商品返佣。</span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/75 px-3.5 py-2.5">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-100 text-xs font-bold text-primary">4</span>
                  <span>返佣<strong className="text-slate-950">仅支持转入本站账户余额</strong>（满 {formatMoney(minTransferAmount)} 即时到账）。系统自动核查注册与登录 IP，<strong className="text-slate-950">同 IP 关联注册（自刷）将标记关联且不计佣金</strong>，退款或取消订单自动撤销返佣。</span>
                </li>
              </ol>
            </div>
          </div>
        </section>

        {/* 3. 底部全宽记录卡片：返佣记录 / 转入余额记录 */}
        <section className={cn(glass.surface, "rounded-2xl p-4 sm:p-5")}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-orange-100/80 pb-3.5">
            <div className="flex items-center gap-2">
              <div
                ref={recordTabsRef}
                className="relative inline-flex rounded-xl border border-orange-200/70 bg-orange-50/70 p-1"
              >
                {recordTabIndicator.visible ? (
                  <span
                    aria-hidden="true"
                    data-testid="promotion-record-tab-indicator"
                    className={cn(
                      "pointer-events-none absolute top-1 bottom-1 rounded-lg bg-white shadow-xs ring-1 ring-orange-200/70",
                      recordTabIndicator.animated && "transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    )}
                    style={{
                      left: `${recordTabIndicator.left}px`,
                      width: `${recordTabIndicator.width}px`,
                    }}
                  />
                ) : null}
                <button
                  ref={setRecordTabRef("commissions")}
                  type="button"
                  onClick={() => setRecordTab("commissions")}
                  className={cn(
                    "relative z-10 rounded-lg px-4 py-1.5 text-[13px] font-semibold transition-colors duration-200",
                    recordTab === "commissions"
                      ? "text-primary"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  返佣记录
                </button>
                <button
                  ref={setRecordTabRef("transfers")}
                  type="button"
                  onClick={() => setRecordTab("transfers")}
                  className={cn(
                    "relative z-10 rounded-lg px-4 py-1.5 text-[13px] font-semibold transition-colors duration-200",
                    recordTab === "transfers"
                      ? "text-primary"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  转入余额记录
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  data-testid="promotion-record-search-input"
                  value={searchKeyword}
                  onChange={(e) => setSearchKeyword(e.target.value)}
                  placeholder={recordTab === "commissions" ? "搜索好友 / 订单号 / 充值单号" : "搜索流水号 / 备注"}
                  className="h-9 w-64 rounded-xl border border-orange-200/85 bg-white/95 pl-9 pr-8 text-[13px] text-slate-800 shadow-2xs transition placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 sm:w-72"
                />
                {searchKeyword ? (
                  <button
                    type="button"
                    onClick={() => setSearchKeyword("")}
                    aria-label="清空搜索"
                    className="absolute right-2.5 top-1/2 z-10 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 transition hover:bg-orange-50 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void loadPromotionData(page, true)}
                disabled={requestLoading}
                className="h-9 rounded-xl border-orange-200/85 bg-white px-3.5 text-[13px] font-medium shadow-2xs hover:bg-orange-50/70"
              >
                <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", requestLoading && "animate-spin")} />
                刷新记录
              </Button>
            </div>
          </div>

          {recordTab === "commissions" ? (
            <>
              <div
                data-testid="promotion-commissions-table-box"
                className={cn(glass.table, "mt-3.5 min-h-[468px] overflow-x-auto rounded-xl")}
                data-empty={filteredRecords.length === 0 ? "true" : undefined}
              >
                <table className="w-full min-w-[720px] text-left text-[13px] sm:text-sm">
                  <thead>
                    <tr className="border-b border-orange-100/80 text-[13px]">
                      <th className="py-3 pl-4 pr-3 font-semibold">被邀请好友</th>
                      <th className="py-3 px-3 font-semibold">来源 / 单号</th>
                      <th className="py-3 px-3 text-right font-semibold">计佣金额</th>
                      <th className="py-3 px-3 text-center font-semibold">佣金率</th>
                      <th className="py-3 px-3 text-right font-semibold">返佣金额</th>
                      <th className="py-2.5 px-3 text-center font-semibold">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              data-testid="promotion-status-header-filter"
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset transition",
                                statusFilter === "all"
                                  ? "bg-white/90 text-slate-700 ring-orange-200/80 hover:bg-orange-50 hover:text-primary"
                                  : statusStyles[statusFilter]
                              )}
                            >
                              <span>{statusFilter === "all" ? "状态 · 全部" : statusLabels[statusFilter]}</span>
                              <ChevronDown className="h-3.5 w-3.5 opacity-80" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="center"
                            sideOffset={6}
                            className="min-w-[132px] rounded-xl border border-orange-100/90 bg-white/95 p-1.5 shadow-lg backdrop-blur-md"
                          >
                            {(["all", "available", "pending", "withdrawn", "cancelled"] as const).map((key) => {
                              const active = statusFilter === key;
                              return (
                                <DropdownMenuItem
                                  key={key}
                                  onClick={() => setStatusFilter(key)}
                                  className={cn(
                                    "flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium",
                                    active && "bg-orange-50/95 font-semibold text-primary"
                                  )}
                                >
                                  <span
                                    className={cn(
                                      "inline-flex rounded-full px-2 py-0.5 text-xs ring-1 ring-inset",
                                      key === "all"
                                        ? "bg-slate-50 text-slate-700 ring-slate-200/80"
                                        : statusStyles[key]
                                    )}
                                  >
                                    {key === "all" ? "全部状态" : statusLabels[key]}
                                  </span>
                                  {active ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
                                </DropdownMenuItem>
                              );
                            })}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </th>
                      <th className="py-3 pl-3 pr-4 text-right font-semibold">时间</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-orange-100/60">
                    {loading ? (
                      <tr>
                        <td colSpan={7} className="h-[416px] text-center align-middle text-sm text-slate-400">
                          正在读取返佣记录...
                        </td>
                      </tr>
                    ) : filteredRecords.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="h-[416px] text-center align-middle text-sm text-slate-500">
                          暂无匹配返佣记录，分享您的专属短链或海报给好友即可开始赚取 3% 返佣
                        </td>
                      </tr>
                    ) : (
                      filteredRecords.map((row) => (
                        <tr key={row.id} className="transition-colors">
                          <td className="py-3 pl-4 pr-3 font-medium text-slate-800">{row.referredUser}</td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2">
                              <span
                                className={cn(
                                  "inline-flex shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold",
                                  row.sourceType === "recharge"
                                    ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200/80"
                                    : "bg-orange-50 text-primary ring-1 ring-inset ring-orange-200/80"
                                )}
                              >
                                {row.sourceType === "recharge" ? "账户充值" : "商品订单"}
                              </span>
                              <span className="font-mono text-[13px] text-slate-600">{row.orderNo}</span>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums text-slate-700">{formatMoney(row.orderAmount)}</td>
                          <td className="py-3 px-3 text-center tabular-nums text-slate-600">{(row.commissionRate * 100).toFixed(0)}%</td>
                          <td className="py-3 px-3 text-right font-semibold tabular-nums text-primary">+{formatMoney(row.commissionAmount)}</td>
                          <td className="py-3 px-3 text-center">
                            <div className="inline-flex flex-col items-center gap-0.5">
                              <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", statusStyles[row.status])}>
                                {statusLabels[row.status]}
                              </span>
                              {row.status === "pending" && row.availableAt ? (
                                <span className="text-[11px] tabular-nums text-amber-700/85">
                                  {formatDateTime(row.availableAt).slice(5)} 解冻
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="py-3 pl-3 pr-4 text-right text-[13px] tabular-nums text-slate-500">{formatDateTime(row.paidAt)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-orange-100/80 pt-3.5 text-[13px] text-slate-600">
                <span>共 {data?.count ?? 0} 条返佣记录</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-orange-100 bg-white text-slate-600 hover:bg-orange-50 disabled:opacity-40"
                    aria-label="上一页"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="px-2 font-semibold text-slate-700">
                    {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-orange-100 bg-white text-slate-600 hover:bg-orange-50 disabled:opacity-40"
                    aria-label="下一页"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div
              data-testid="promotion-transfers-table-box"
              className={cn(glass.table, "mt-3.5 min-h-[468px] overflow-x-auto rounded-xl")}
              data-empty={filteredTransfers.length === 0 ? "true" : undefined}
            >
              <table className="w-full min-w-[660px] text-left text-[13px] sm:text-sm">
                <thead>
                  <tr className="border-b border-orange-100/80 text-[13px]">
                    <th className="py-3 pl-4 pr-3 font-semibold">流水编号</th>
                    <th className="py-3 px-3 font-semibold">说明</th>
                    <th className="py-3 px-3 text-right font-semibold">转入金额</th>
                    <th className="py-3 px-3 text-right font-semibold">转入后余额</th>
                    <th className="py-3 px-3 text-center font-semibold">状态</th>
                    <th className="py-3 pl-3 pr-4 text-right font-semibold">时间</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-orange-100/60">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="h-[416px] text-center align-middle text-sm text-slate-400">
                        正在读取转入余额记录...
                      </td>
                    </tr>
                  ) : filteredTransfers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="h-[416px] text-center align-middle text-sm text-slate-500">
                        暂无转入余额记录
                      </td>
                    </tr>
                  ) : (
                    filteredTransfers.map((row) => (
                      <tr key={row.id} className="transition-colors">
                        <td className="py-3 pl-4 pr-3 font-mono text-[13px] text-slate-600">{row.transactionNo}</td>
                        <td className="py-3 px-3 text-slate-700">{row.remark}</td>
                        <td className="py-3 px-3 text-right font-semibold tabular-nums text-emerald-700">+{formatMoney(row.amount)}</td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-700">
                          {row.balanceAfter !== null ? formatMoney(row.balanceAfter) : "-"}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200/80">
                            已转入余额
                          </span>
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right text-[13px] tabular-nums text-slate-500">{formatDateTime(row.createdAt)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* 转入本站账户余额弹窗 */}
      <Dialog open={transferModalOpen} onOpenChange={setTransferModalOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-100 text-primary">
                <ArrowRightLeft className="h-4 w-4" />
              </span>
              <span>佣金转入本站余额</span>
            </DialogTitle>
            <DialogDescription>
              返佣仅支持转入您的简联商城账户余额，即时到账且无手续费。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-1">
            <div className="flex items-center justify-between rounded-xl border border-orange-200/80 bg-orange-50/60 px-4 py-3.5">
              <div>
                <div className="text-xs text-slate-500">当前可转入佣金</div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-primary">
                  {formatMoney(availableCommission)}
                </div>
              </div>
              <Wallet className="h-7 w-7 text-primary/70" />
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs">
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-500">到账账户</span>
                <span className="font-semibold text-slate-900">{data?.userEmail || "当前登录账户"}</span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200/70 py-1">
                <span className="text-slate-500">到账方式</span>
                <span className="font-semibold text-emerald-700">本站账户余额（实时到账）</span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200/70 py-1">
                <span className="text-slate-500">最低转入门槛</span>
                <span className="font-semibold tabular-nums text-slate-900">{formatMoney(minTransferAmount)}</span>
              </div>
            </div>

            {!canTransfer ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-5 text-amber-800">
                当前可转佣金尚未达到最低转入门槛，还差 <strong>{formatMoney(shortfallAmount)}</strong>。累计满 {formatMoney(minTransferAmount)} 后即可一键转入本站余额。
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setTransferModalOpen(false)} disabled={transferring}>
                取消
              </Button>
              <Button
                type="button"
                onClick={() => void handleTransferToBalance()}
                disabled={!canTransfer || transferring}
              >
                {transferring ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    正在转入...
                  </>
                ) : canTransfer ? (
                  `确认全部转入 (${formatMoney(availableCommission)})`
                ) : (
                  "未达到最低转入门槛"
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      </>
  );
}
