"use client";

import { useEffect, useMemo, useRef, useState, useCallback, type MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  KeyRound,
  Lock,
  MessageCircle,
  PackageCheck,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { useAccountEmail } from "@/components/account/AccountEmailContext";
import glass from "@/components/account/AccountGlass.module.css";
import styles from "@/components/account/AccountCenter.module.css";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";
import { safeLocalStorageRemove } from "@/lib/browser/safe-storage";

const tabs = [
  { value: "overview", label: "概览" },
  { value: "calls", label: "调用记录" },
  { value: "orders", label: "API 订单" },
  { value: "docs", label: "接口文档" },
  { value: "security", label: "安全设置" },
] as const;

type ApiTab = (typeof tabs)[number]["value"];
type MerchantApiStatus = "unapplied" | "pending" | "approved";
type WhitelistState = "enforced" | "unconfigured" | "all_disabled";

export interface ApiApplicationRecord {
  id: string;
  email: string;
  merchantName: string;
  businessScenario: string;
  serverIps: string[];
  contact: string;
  status: "pending" | "approved" | "rejected" | "revoked";
  appliedAt: string;
  appId?: string;
  appSecret?: string;
}

export interface ApiOrderItem {
  id: string;
  orderNo: string;
  productName: string;
  amount: number;
  status: string;
  createdAt: string;
}

type CachedMerchantApiSnapshot = {
  email: string;
  status: MerchantApiStatus;
  wasRevoked: boolean;
  appId: string;
  appSecretPrefix: string;
  whitelistIps: string[];
  whitelistState: WhitelistState;
};

const API_STATUS_LAYOUT_HINT_KEY = "jianlian_api_status_layout_hint";

let cachedMerchantApiSnapshot: CachedMerchantApiSnapshot | null = null;

export default function AccountApiPage() {
  const router = useRouter();
  const email = useAccountEmail();
  const initialSnapshot = email && cachedMerchantApiSnapshot?.email === email ? cachedMerchantApiSnapshot : null;
  const [activeTab, setActiveTab] = useState<ApiTab>("overview");
  const [apiStatus, setApiStatus] = useState<MerchantApiStatus>(() => initialSnapshot?.status ?? "unapplied");
  const [statusLoading, setStatusLoading] = useState<boolean>(() => !initialSnapshot);
  const [layoutStatusHint, setLayoutStatusHint] = useState<MerchantApiStatus>(
    () => initialSnapshot?.status ?? "unapplied"
  );

  useEffect(() => {
    if (initialSnapshot || typeof window === "undefined") return;
    try {
      const saved = window.sessionStorage.getItem(API_STATUS_LAYOUT_HINT_KEY);
      if (saved === "approved" || saved === "pending" || saved === "unapplied") {
        setLayoutStatusHint(saved);
      }
    } catch {
      /* Ignore storage failures */
    }
  }, [initialSnapshot]);
  const [wasRevoked, setWasRevoked] = useState<boolean>(() => initialSnapshot?.wasRevoked ?? false);
  const [viewingDocsWhileUnapproved, setViewingDocsWhileUnapproved] = useState<boolean>(false);
  const [panelLeaving, setPanelLeaving] = useState<boolean>(false);
  const switchTimerRef = useRef<number | null>(null);
  const [appId, setAppId] = useState<string>(() => initialSnapshot?.appId ?? "");
  const [apiKey, setApiKey] = useState<string>(() => initialSnapshot?.appSecretPrefix ?? "");
  const [showKey, setShowKey] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<boolean>(false);
  const [copiedAppId, setCopiedAppId] = useState<boolean>(false);
  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);
  const [whitelistIps, setWhitelistIps] = useState<string[]>(() => initialSnapshot?.whitelistIps ?? []);
  const [whitelistState, setWhitelistState] = useState<WhitelistState>(
    () => initialSnapshot?.whitelistState ?? "unconfigured"
  );
  const [merchantBalance, setMerchantBalance] = useState<number>(0);
  const [apiOrders, setApiOrders] = useState<ApiOrderItem[]>([]);

  // 重置密钥二次确认弹窗状态
  const [resetDialogOpen, setResetDialogOpen] = useState<boolean>(false);
  const [resettingKey, setResettingKey] = useState<boolean>(false);

  const {
    containerRef: apiTabsRef,
    setItemRef: setApiTabRef,
    indicator: apiTabIndicator,
  } = useSlidingIndicator<ApiTab>(apiStatus === "approved" ? activeTab : null, [apiStatus]);

  // 申请表单状态
  const [merchantName, setMerchantName] = useState("");
  const [businessScenario, setBusinessScenario] = useState("");
  const [applyIps, setApplyIps] = useState("");
  const [contactInfo, setContactInfo] = useState("");
  const [submittingApply, setSubmittingApply] = useState(false);

  // API 订单分页与搜索状态
  const [ordersSearch, setOrdersSearch] = useState<string>("");
  const [ordersPage, setOrdersPage] = useState<number>(1);
  const [ordersPageSize, setOrdersPageSize] = useState<number>(10);

  const baseUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/v1`
      : "https://www.jianlian.shop/api/v1";

  useEffect(() => {
    try {
      router.prefetch("/api-docs");
      router.prefetch("/products/account-recharge");
    } catch {}
    return () => {
      if (switchTimerRef.current !== null) {
        window.clearTimeout(switchTimerRef.current);
      }
    };
  }, [router]);

  const runPanelMorphSwitch = useCallback((applyNext: () => void) => {
    if (typeof window === "undefined") {
      applyNext();
      return;
    }
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      applyNext();
      return;
    }
    if (switchTimerRef.current !== null) {
      window.clearTimeout(switchTimerRef.current);
    }
    setPanelLeaving(true);
    switchTimerRef.current = window.setTimeout(() => {
      switchTimerRef.current = null;
      applyNext();
      setPanelLeaving(false);
    }, 180);
  }, []);

  const navigateWithPanelMorph = useCallback(
    (event: MouseEvent<HTMLElement>, href: string) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
        return;
      }
      event.preventDefault();
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
        router.push(href);
        return;
      }
      if (switchTimerRef.current !== null) {
        window.clearTimeout(switchTimerRef.current);
      }
      setPanelLeaving(true);
      switchTimerRef.current = window.setTimeout(() => {
        switchTimerRef.current = null;
        router.push(href);
      }, 170);
    },
    [router]
  );

  // 从服务端数据库同步真实商户 API 状态
  const syncMerchantApiState = useCallback(async () => {
    if (typeof window === "undefined") return;

    const userEmail = email || "developer@example.com";
    safeLocalStorageRemove(`jianlian_mch_app_status_${userEmail}`);
    safeLocalStorageRemove(`jianlian_developer_key_${userEmail}`);
    safeLocalStorageRemove(`jianlian_mch_app_id_${userEmail}`);
    safeLocalStorageRemove(`jianlian_mch_whitelist_${userEmail}`);
    safeLocalStorageRemove("jianlian_admin_api_applications");

    try {
      const res = await fetch("/api/account/agent-api", { cache: "no-store" });
      if (!res.ok) {
        setApiStatus("unapplied");
        setWasRevoked(false);
        setAppId("");
        setApiKey("");
        setWhitelistIps([]);
        setWhitelistState("unconfigured");
        return;
      }
      const payload = (await res.json().catch(() => null)) as {
        status?: MerchantApiStatus;
        wasRevoked?: boolean;
        application?: {
          appId?: string;
          appSecretPrefix?: string;
        } | null;
        whitelistIps?: string[];
        whitelistState?: WhitelistState;
      } | null;

      const nextStatus = payload?.status ?? "unapplied";
      setLayoutStatusHint(nextStatus);
      try {
        window.sessionStorage.setItem(API_STATUS_LAYOUT_HINT_KEY, nextStatus);
      } catch {
        /* Ignore storage failures */
      }
      if (nextStatus === "approved") {
        const nextAppId = payload?.application?.appId ?? "";
        const nextPrefix = payload?.application?.appSecretPrefix ?? "";
        const nextIps = Array.isArray(payload?.whitelistIps) ? payload?.whitelistIps ?? [] : [];
        const nextWlState: WhitelistState =
          payload?.whitelistState ?? (nextIps.length > 0 ? "enforced" : "unconfigured");
        if (email) {
          cachedMerchantApiSnapshot = {
            email,
            status: "approved",
            wasRevoked: false,
            appId: nextAppId,
            appSecretPrefix: nextPrefix,
            whitelistIps: nextIps,
            whitelistState: nextWlState,
          };
        }
        setApiStatus("approved");
        setWasRevoked(false);
        setViewingDocsWhileUnapproved(false);
        setAppId(nextAppId);
        // 若刚重置过密钥保留本次明文，否则使用服务端脱敏前缀
        setApiKey((prev) =>
          prev && prev.startsWith("jl_live_") && !prev.includes("****")
            ? prev
            : nextPrefix
        );
        setWhitelistIps(nextIps);
        setWhitelistState(nextWlState);
        return;
      }

      if (nextStatus === "pending") {
        if (email) {
          cachedMerchantApiSnapshot = {
            email,
            status: "pending",
            wasRevoked: false,
            appId: "",
            appSecretPrefix: "",
            whitelistIps: [],
            whitelistState: "unconfigured",
          };
        }
        setApiStatus("pending");
        setWasRevoked(false);
        setAppId("");
        setApiKey("");
        setWhitelistIps([]);
        setWhitelistState("unconfigured");
        return;
      }

      const nextRevoked = payload?.wasRevoked === true;
      if (email) {
        cachedMerchantApiSnapshot = {
          email,
          status: "unapplied",
          wasRevoked: nextRevoked,
          appId: "",
          appSecretPrefix: "",
          whitelistIps: [],
          whitelistState: "unconfigured",
        };
      }
      setApiStatus("unapplied");
      setWasRevoked(nextRevoked);
      setAppId("");
      setApiKey("");
      setWhitelistIps([]);
      setWhitelistState("unconfigured");
    } catch {
      // 网络波动时维持当前视图，等待下次同步
    } finally {
      setStatusLoading(false);
    }
  }, [email]);

  useEffect(() => {
    void syncMerchantApiState();
    const onSync = () => {
      void syncMerchantApiState();
    };
    window.addEventListener("focus", onSync);
    window.addEventListener("jianlian-admin-badges-updated", onSync);
    return () => {
      window.removeEventListener("focus", onSync);
      window.removeEventListener("jianlian-admin-badges-updated", onSync);
    };
  }, [syncMerchantApiState]);

  // 读取真实用户账户余额与订单
  useEffect(() => {
    let active = true;
    fetch("/api/account/assets?lite=1", { cache: "no-store" })
      .then((res) => (res.ok ? res.json().catch(() => null) : null))
      .then((payload) => {
        if (!active || !payload) return;
        const rawBal = payload?.summary?.availableBalance ?? payload?.profile?.balance ?? payload?.balance;
        const num = Number(rawBal);
        if (Number.isFinite(num) && num >= 0) {
          setMerchantBalance(num);
        }
      })
      .catch(() => {});

    fetch("/api/orders?page=1&pageSize=50", { cache: "no-store" })
      .then((res) => (res.ok ? res.json().catch(() => null) : null))
      .then((payload) => {
        if (!active || !payload) return;
        const rows = Array.isArray(payload?.orders) ? payload.orders : [];
        const mappedOrders: ApiOrderItem[] = rows
          .filter((row: Record<string, unknown>) => {
            const note = String(row.customer_note ?? "").toLowerCase();
            return (
              row.source === "api" ||
              row.channel === "api" ||
              row.order_source === "api" ||
              note.includes("open_api") ||
              note.includes("api:")
            );
          })
          .map((row: Record<string, unknown>) => {
            const items = Array.isArray(row.order_items)
              ? (row.order_items as Array<Record<string, unknown>>)
              : [];
            const firstItem = items[0] ?? null;
            const statusMap: Record<string, string> = {
              delivered: "已发货",
              completed: "已完成",
              paid: "已支付",
              processing: "处理中",
              pending_payment: "待支付",
              cancelled: "已取消",
              expired: "已过期",
              refunded: "已退款",
            };
            const dt = row.created_at ? new Date(String(row.created_at)) : null;
            const pad = (n: number) => String(n).padStart(2, "0");
            const formatted =
              dt && !Number.isNaN(dt.getTime())
                ? `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`
                : "—";
            return {
              id: String(row.id ?? row.order_no ?? ""),
              orderNo: String(row.order_no ?? row.id ?? "—"),
              productName: String(firstItem?.product_name ?? row.product_name ?? "数字商品"),
              amount: Number(row.total_amount ?? 0),
              status: statusMap[String(row.status ?? "")] || String(row.status ?? "处理中"),
              createdAt: formatted,
            };
          });
        setApiOrders(mappedOrders);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [email]);

  // 提交真实 API 接入申请
  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!merchantName.trim()) {
      toast.error("请填写您的承接网站 / 对接平台名称与网址");
      return;
    }
    if (!businessScenario.trim()) {
      toast.error("请描述您的业务对接场景");
      return;
    }
    const ipsParsed = applyIps
      .split(/[\n,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (ipsParsed.length === 0) {
      toast.error("请至少填写 1 个拟加白的服务器公网 IP / CIDR");
      return;
    }

    setSubmittingApply(true);
    try {
      const res = await fetch("/api/account/agent-api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "apply",
          merchantName: merchantName.trim(),
          businessScenario: businessScenario.trim(),
          serverIps: ipsParsed,
          contact: contactInfo.trim() || email || "",
        }),
      });
      const payload = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || payload?.ok === false) {
        throw new Error(payload?.error || "API 申请提交失败，请稍后重试");
      }
      setApiStatus("pending");
      setWasRevoked(false);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("jianlian-admin-badges-updated"));
      }
      toast.success("API 申请已成功提交，平台管理员审核中！");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "API 申请提交失败");
    } finally {
      setSubmittingApply(false);
    }
  };

  const handleCopyKey = () => {
    if (!apiKey) return;
    if (apiKey.includes("****")) {
      toast.info("当前仅展示脱敏密钥前缀；如需获取完整明文密钥，请点击「重置密钥」重新签发。");
      return;
    }
    navigator.clipboard
      ?.writeText(apiKey)
      .then(() => {
        setCopiedKey(true);
        toast.success("商户密钥 (AppSecret) 已复制");
        setTimeout(() => setCopiedKey(false), 2000);
      })
      .catch(() => toast.error("复制失败，请手动复制"));
  };

  const handleCopyAppId = () => {
    if (!appId) return;
    navigator.clipboard
      ?.writeText(appId)
      .then(() => {
        setCopiedAppId(true);
        toast.success("商户 ID (AppID) 已复制");
        setTimeout(() => setCopiedAppId(false), 2000);
      })
      .catch(() => toast.error("复制失败，请手动复制"));
  };

  const handleCopyUrl = () => {
    navigator.clipboard
      ?.writeText(baseUrl)
      .then(() => {
        setCopiedUrl(true);
        toast.success("接口地址已复制到剪贴板");
        setTimeout(() => setCopiedUrl(false), 2000);
      })
      .catch(() => toast.error("复制失败，请手动复制"));
  };

  const handleConfirmResetKey = async () => {
    if (resettingKey) return;
    setResettingKey(true);
    try {
      const res = await fetch("/api/account/agent-api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_secret" }),
      });
      const payload = (await res.json().catch(() => null)) as {
        ok?: boolean;
        issuedSecret?: string;
        appSecretPrefix?: string;
        error?: string;
      } | null;
      if (!res.ok || !payload?.issuedSecret) {
        throw new Error(payload?.error || "商户密钥重置失败");
      }
      setApiKey(payload.issuedSecret);
      setShowKey(true);
      setResetDialogOpen(false);
      toast.success("商户密钥已重置并立即生效，请及时复制保存（离开页面后仅展示脱敏前缀）");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "商户密钥重置失败");
    } finally {
      setResettingKey(false);
    }
  };

  const maskedKey = apiKey
    ? apiKey.includes("****")
      ? apiKey
      : `${apiKey.slice(0, 10)}${"•".repeat(20)}${apiKey.slice(-4)}`
    : "正在读取开发者凭证...";

  const apiMetrics = useMemo(() => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const todayPrefix = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const todayOrders = apiOrders.filter((o) => o.createdAt.startsWith(todayPrefix));
    const todayAmount = todayOrders.reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
    return {
      todayOrderCount: todayOrders.length,
      todayAmount,
    };
  }, [apiOrders]);

  // API 订单搜索与分页
  const filteredOrders = useMemo(() => {
    const q = ordersSearch.trim().toLowerCase();
    if (!q) return apiOrders;
    return apiOrders.filter(
      (o) =>
        o.orderNo.toLowerCase().includes(q) ||
        o.productName.toLowerCase().includes(q)
    );
  }, [apiOrders, ordersSearch]);

  const totalOrdersPages = Math.max(1, Math.ceil(filteredOrders.length / ordersPageSize));
  const pagedOrders = useMemo(() => {
    const start = (ordersPage - 1) * ordersPageSize;
    return filteredOrders.slice(start, start + ordersPageSize);
  }, [filteredOrders, ordersPage, ordersPageSize]);

  const whitelistSummaryText =
    whitelistState === "enforced"
      ? `已加白 ${whitelistIps.length} 个 IP`
      : whitelistState === "all_disabled"
        ? "已全停用（拦截）"
        : "暂未绑定 IP";

  return (
    <div
      data-account-page="/account/api"
      data-account-ready={!statusLoading}
      aria-busy={statusLoading}
      className={`${styles.page} ${styles.apiPage} flex min-w-0 flex-col gap-5`}
      data-testid="account-api-page"
    >
      {/* 头部面板 */}
      <section className={`${glass.surface} ${styles.panel} overflow-hidden`}>
        <header className={`${styles.pageHeader} flex flex-wrap items-center justify-between gap-4`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`${glass.icon} h-11 w-11`}>
              <Code2 className="h-5 w-5 text-primary" strokeWidth={1.6} aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-xl font-semibold text-slate-900">API 开放平台</h1>
              <p className="mt-1 text-sm text-slate-500">商户接口凭证、目录与订单查询、账户余额与白名单管控</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/api-docs"
              onClick={(event) => navigateWithPanelMorph(event, "/api-docs")}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50/90 px-3 text-xs font-bold text-primary shadow-2xs transition-all hover:border-orange-300 hover:bg-orange-100/80 active:scale-[0.98]"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              独立开发文档
            </Link>
            <Button
              type="button"
              variant="outline"
              data-testid="account-api-toggle-docs-btn"
              className="border-orange-200 bg-white/85 font-bold text-xs shadow-2xs transition-all hover:border-orange-300 hover:bg-orange-50 hover:text-primary active:scale-[0.98]"
              onClick={() => {
                runPanelMorphSwitch(() => {
                  if (apiStatus === "approved") {
                    setActiveTab("docs");
                  } else {
                    setViewingDocsWhileUnapproved((prev) => !prev);
                  }
                });
              }}
            >
              <BookOpen className="mr-2 h-4 w-4 text-primary" aria-hidden="true" />
              {apiStatus !== "approved" && viewingDocsWhileUnapproved
                ? "返回 API 接入申请"
                : "查看接口速查"}
            </Button>
          </div>
        </header>
      </section>

      {/* 首次拉取真实 API 开通状态占位：按记忆状态严格 1:1 匹配（已开通多格看板 vs 未申请/待审居中 1×1 单卡） */}
      {statusLoading && !viewingDocsWhileUnapproved ? (
        layoutStatusHint === "approved" ? (
          <section
            data-testid="account-api-status-loading"
            data-api-skeleton-variant="approved"
            role="status"
            aria-label="正在同步 API 开放平台状态"
            className={`${glass.surface} ${styles.panel} flex min-h-[380px] flex-1 flex-col gap-4 p-6`}
          >
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(230px,0.36fr)]">
              <div className="catalog-placeholder h-[176px] rounded-2xl border border-orange-100/70" />
              <div className="catalog-placeholder h-[176px] rounded-2xl border border-orange-100/70" style={{ animationDelay: "60ms" }} />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {[0, 1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="catalog-placeholder h-[88px] rounded-2xl border border-orange-100/70"
                  style={{ animationDelay: `${100 + i * 35}ms` }}
                />
              ))}
            </div>
            <div className="grid min-h-[180px] flex-1 gap-4 lg:grid-cols-2">
              <div className="catalog-placeholder min-h-[180px] rounded-2xl border border-orange-100/70" style={{ animationDelay: "260ms" }} />
              <div className="catalog-placeholder min-h-[180px] rounded-2xl border border-orange-100/70" style={{ animationDelay: "300ms" }} />
            </div>
          </section>
        ) : (
          <section
            data-testid="account-api-status-loading"
            data-api-skeleton-variant={layoutStatusHint}
            role="status"
            aria-label="正在同步 API 开放平台状态"
            className={`${glass.surface} ${styles.panel} flex min-h-[380px] flex-1 flex-col items-center justify-center p-6 sm:p-8`}
          >
            <div className="mx-auto w-full max-w-2xl space-y-5">
              <div className="space-y-2.5">
                <div className="catalog-placeholder h-7 w-56 rounded-xl border border-orange-100/70" />
                <div className="catalog-placeholder h-4 w-full rounded-lg border border-orange-100/60" style={{ animationDelay: "55ms" }} />
                <div className="catalog-placeholder h-4 w-4/5 rounded-lg border border-orange-100/60" style={{ animationDelay: "95ms" }} />
              </div>
              <div className="space-y-3.5 pt-1">
                <div className="catalog-placeholder h-11 w-full rounded-xl border border-orange-100/70" style={{ animationDelay: "135ms" }} />
                <div className="catalog-placeholder h-11 w-full rounded-xl border border-orange-100/70" style={{ animationDelay: "175ms" }} />
                <div className="catalog-placeholder h-24 w-full rounded-xl border border-orange-100/70" style={{ animationDelay: "215ms" }} />
                <div className="catalog-placeholder h-11 w-40 rounded-xl border border-orange-100/75" style={{ animationDelay: "255ms" }} />
              </div>
            </div>
          </section>
        )
      ) : apiStatus === "unapplied" && !viewingDocsWhileUnapproved ? (
        /* 未开通状态：申请表单 */
        <section
          key="api-apply-form"
          data-testid="account-api-apply-card"
          className={cn(
            `${glass.surface} ${styles.panel} flex min-h-0 flex-1 flex-col items-center justify-center p-6 sm:p-8`,
            panelLeaving ? "auth-panel-leave" : "auth-panel-enter"
          )}
        >
          <div className="mx-auto w-full max-w-2xl space-y-6 text-left">
            {wasRevoked && (
              <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/90 px-4 py-3 text-xs text-rose-800 shadow-2xs">
                <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                <div className="min-w-0 space-y-0.5">
                  <p className="font-bold text-rose-900">您的 API 接入权限已被管理员收回</p>
                  <p className="text-rose-700/90 md:whitespace-nowrap">原 AppID、AppSecret 与白名单 IP 均已停用失效，如需继续对接开放平台接口，请重新提交接入申请。</p>
                </div>
              </div>
            )}
            <div className="space-y-2">
              <h2 className="text-2xl font-black text-slate-900 tracking-tight">
                申请开通 API 接口权限
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                为保证生产平台交易合规与商户资金安全，API 接口采用<strong>审核与白名单准入制</strong>。开通后系统将分配专属商户 ID (AppID) 与商户密钥 (AppSecret)，并由平台管理员统一管控服务器出口 IP 白名单。
              </p>
            </div>

            <form onSubmit={handleSubmitApplication} className="w-full space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="merchantName" className="text-xs font-semibold text-slate-700">
                  承接网站 / 对接平台（名称及网址） <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="merchantName"
                  value={merchantName}
                  onChange={(e) => setMerchantName(e.target.value)}
                  placeholder="例如：XX 发卡网（https://your-shop.com）或对接站点域名"
                  className="h-11 rounded-xl bg-white text-sm"
                  maxLength={160}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="businessScenario" className="text-xs font-semibold text-slate-700">
                  接入业务场景说明 <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="businessScenario"
                  value={businessScenario}
                  onChange={(e) => setBusinessScenario(e.target.value)}
                  placeholder="例如：商品库存同步、订单履约状态查询与分销对接"
                  className="h-11 rounded-xl bg-white text-sm"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="applyIps" className="text-xs font-semibold text-slate-700">
                  拟加白的服务器公网 IP / CIDR <span className="text-red-500">*</span>
                  <span className="ml-1 font-normal text-slate-500">（必填，支持后续联系客服增删）</span>
                </Label>
                <textarea
                  id="applyIps"
                  rows={3}
                  value={applyIps}
                  onChange={(e) => setApplyIps(e.target.value)}
                  placeholder={"例如：203.0.113.10 或 203.0.113.0/24（每行一个；IPv4 支持单 IP 或 /24~/32，IPv6 支持单 IP 或 /64~/128）"}
                  className="w-full rounded-xl border border-orange-200 bg-white p-3 font-mono text-xs text-slate-800 shadow-2xs focus:outline-none focus:ring-2 focus:ring-primary/40"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="contactInfo" className="text-xs font-semibold text-slate-700">
                  常用联系方式（选填，便于技术联调沟通）
                </Label>
                <Input
                  id="contactInfo"
                  value={contactInfo}
                  onChange={(e) => setContactInfo(e.target.value)}
                  placeholder="例如：Telegram @your_handle / 联系邮箱"
                  className="h-11 rounded-xl bg-white text-sm"
                />
              </div>

              <div className="pt-2">
                <Button
                  type="submit"
                  disabled={submittingApply}
                  className="h-11 px-6 rounded-xl font-bold text-sm shadow-sm"
                >
                  {submittingApply ? "正在提交申请..." : "立即提交接入申请"}
                </Button>
              </div>
            </form>
          </div>
        </section>
      ) : apiStatus === "pending" && !viewingDocsWhileUnapproved ? (
        /* 申请审核中状态 */
        <section
          key="api-pending-card"
          className={cn(
            `${glass.surface} ${styles.panel} flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center space-y-4`,
            panelLeaving ? "auth-panel-leave" : "auth-panel-enter"
          )}
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 shadow-xs">
            <Clock className="h-7 w-7 animate-pulse" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="text-xl font-bold text-slate-900">API 接入申请正在审核中</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              您的商户对接申请已成功提交至平台风控与安全中心。管理员审核通过后将为您分配专属 AppID，并自动将申请时填写的有效 IP 加入白名单，通常在 1 个工作日内完成。
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={openPublicSupport} className="rounded-xl text-xs">
              <MessageCircle className="mr-1.5 h-3.5 w-3.5 text-primary" />
              联系在线客服加急
            </Button>
          </div>
        </section>
      ) : apiStatus === "approved" ? (
        /* 已开通状态：商户开发者控制台 */
        <>
          <div className={styles.apiTop}>
            <section className={`${glass.surface} ${styles.panel} p-5 sm:p-6 space-y-4`} aria-labelledby="api-credentials-title">
              <div className="flex items-center justify-between gap-3">
                <h2 id="api-credentials-title" className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />
                  商户凭证 (AppID & AppSecret)
                </h2>
              </div>

              {/* 商户 ID */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">商户 ID (AppID · 对应请求头 X-Merchant-Id)</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={appId || "读取中..."}
                    readOnly
                    className="flex-1 rounded-xl border border-orange-200/80 bg-white/90 px-3.5 py-2 text-xs font-mono font-bold text-slate-800 shadow-2xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!appId}
                    onClick={handleCopyAppId}
                    className="rounded-xl border-orange-200 hover:bg-orange-50 text-xs font-semibold"
                  >
                    {copiedAppId ? <Check className="h-3.5 w-3.5 mr-1 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 mr-1 text-slate-500" />}
                    {copiedAppId ? "已复制" : "复制"}
                  </Button>
                </div>
              </div>

              {/* 商户密钥 */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">商户密钥 (AppSecret · 对应 Authorization: Bearer)</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={showKey ? apiKey : maskedKey}
                    readOnly
                    className="flex-1 rounded-xl border border-orange-200/80 bg-white/90 px-3.5 py-2 text-xs font-mono font-medium text-slate-800 shadow-2xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowKey(!showKey)}
                    className="rounded-xl border-orange-200 hover:bg-orange-50 text-xs font-semibold"
                  >
                    {showKey ? <EyeOff className="h-3.5 w-3.5 mr-1 text-slate-500" /> : <Eye className="h-3.5 w-3.5 mr-1 text-slate-500" />}
                    {showKey ? "隐藏" : "显示"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCopyKey}
                    className="rounded-xl border-orange-200 hover:bg-orange-50 text-xs font-semibold"
                  >
                    {copiedKey ? <Check className="h-3.5 w-3.5 mr-1 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 mr-1 text-slate-500" />}
                    {copiedKey ? "已复制" : "复制"}
                  </Button>
                </div>
                {apiKey.includes("****") && (
                  <p className="text-[11px] text-slate-500">
                    首次获取完整明文密钥或遗失原密钥时，请点击右侧「重置密钥」重新签发并存入服务端环境变量。
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                <span className="truncate">接口基地址：<code className="text-slate-700 font-mono font-semibold">{baseUrl}</code></span>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="text-primary hover:underline shrink-0 ml-2 font-medium"
                >
                  {copiedUrl ? "已复制地址" : "复制基地址"}
                </button>
              </div>
            </section>

            <section className={`${glass.surface} ${styles.panel} p-5 sm:p-6`} aria-labelledby="api-actions-title">
              <h2 id="api-actions-title" className="text-base font-semibold text-slate-900">
                快捷操作与安全
              </h2>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="account-api-reset-secret-btn"
                  onClick={() => setResetDialogOpen(true)}
                  className="rounded-xl border-orange-200 hover:bg-orange-50 text-xs font-semibold text-slate-800"
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5 text-primary" />
                  重置密钥
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setActiveTab("security")}
                  className="rounded-xl border-orange-200 hover:bg-orange-50 text-xs font-semibold text-slate-800"
                >
                  <ShieldCheck className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                  白名单状态
                </Button>
                <Link
                  href="/products/account-recharge"
                  onClick={(event) => navigateWithPanelMorph(event, "/products/account-recharge")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-white shadow-2xs transition hover:bg-primary/90 active:scale-[0.98]"
                >
                  <Wallet className="h-3.5 w-3.5" />
                  立即充值
                </Link>
              </div>
              <p className="mt-3 text-xs leading-5 text-slate-500">
                重置密钥无双密钥过渡期，旧 <code className="font-mono text-slate-700">AppSecret</code> 将立即失效并返回 <code className="font-mono text-slate-700">401</code>，请在切换窗口期操作。
              </p>
            </section>
          </div>

          {/* 实时概览指标卡 */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-2xs transition-all hover:shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-600">账户余额</p>
                <Link
                  href="/products/account-recharge"
                  onClick={(event) => navigateWithPanelMorph(event, "/products/account-recharge")}
                  className="text-[11px] font-semibold text-primary hover:underline"
                >
                  充值 →
                </Link>
              </div>
              <div className="mt-2 text-2xl font-bold font-mono text-slate-900">
                ¥{merchantBalance.toFixed(2)}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">CNY 可用余额</p>
            </div>

            <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-2xs transition-all hover:shadow-xs">
              <p className="text-xs font-medium text-slate-600">限流配额</p>
              <div className="mt-2 text-2xl font-bold font-mono text-slate-900">
                60<span className="text-xs font-medium text-slate-400"> /分</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">响应头附带实时余量</p>
            </div>

            <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-2xs transition-all hover:shadow-xs">
              <p className="text-xs font-medium text-slate-600">白名单管控</p>
              <div className="mt-2 text-base font-bold text-slate-900">
                {whitelistSummaryText}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                {whitelistState === "enforced"
                  ? "仅放行列表内公网 IP"
                  : whitelistState === "all_disabled"
                    ? "全停用拦截（联系客服）"
                    : "建议联系客服绑定出口 IP"}
              </p>
            </div>

            <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-2xs transition-all hover:shadow-xs">
              <p className="text-xs font-medium text-slate-600">今日 API 订单</p>
              <div className="mt-2 text-2xl font-bold font-mono text-slate-900">
                {apiMetrics.todayOrderCount}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">累计 {apiOrders.length} 笔</p>
            </div>

            <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-2xs transition-all hover:shadow-xs">
              <p className="text-xs font-medium text-slate-600">今日成交</p>
              <div className="mt-2 text-2xl font-bold font-mono text-slate-900">
                ¥{apiMetrics.todayAmount.toFixed(2)}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">按已标记 API 订单统计</p>
            </div>
          </div>
        </>
      ) : null}

      {/* 选项卡栏 */}
      {apiStatus === "approved" && (
        <div
          ref={apiTabsRef}
          role="tablist"
          aria-label="开放平台工作台切换"
          className="relative flex rounded-2xl bg-orange-100/60 p-1 border border-orange-200/70 shadow-2xs w-fit max-w-full overflow-x-auto"
        >
          {apiTabIndicator.visible && (
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute top-1 bottom-1 rounded-xl bg-white shadow-sm ring-1 ring-orange-200/80",
                apiTabIndicator.animated && "transition-all duration-300 ease-apple-out"
              )}
              style={{
                left: `${apiTabIndicator.left}px`,
                width: `${apiTabIndicator.width}px`,
              }}
            />
          )}
          {tabs.map((tab) => (
            <button
              key={tab.value}
              ref={setApiTabRef(tab.value)}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.value}
              onClick={() => {
                if (activeTab === tab.value) return;
                runPanelMorphSwitch(() => setActiveTab(tab.value));
              }}
              className={cn(
                "relative z-10 flex min-w-[92px] items-center justify-center px-4 py-2 text-xs sm:text-sm font-bold transition-colors duration-200 cursor-pointer rounded-xl whitespace-nowrap",
                activeTab === tab.value
                  ? "text-primary font-black"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* 选项卡内容区 */}
      {(apiStatus === "approved" || viewingDocsWhileUnapproved) ? (
        <div
          key={apiStatus === "approved" ? activeTab : "docs-preview"}
          className={cn("space-y-6", panelLeaving ? "auth-panel-leave" : "auth-panel-enter")}
        >
          {/* 1. 概览 */}
          {apiStatus === "approved" && activeTab === "overview" && (
            <div className="grid gap-6 lg:grid-cols-2">
              <section className={`${glass.surface} ${styles.panel} p-5 flex flex-col justify-between space-y-4`}>
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-orange-100/70">
                    <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Activity className="h-4 w-4 text-primary" />
                      调用配额与日志说明
                    </h2>
                    <span className="text-xs text-slate-400">60 次/分</span>
                  </div>

                  <div className="mt-4 rounded-xl border border-orange-100 bg-orange-50/40 p-4 text-xs leading-6 text-slate-600 space-y-2">
                    <p className="font-semibold text-slate-800">当前暂未持久化服务端 API 调用明细日志</p>
                    <p>
                      为保护商户隐私与降低延迟，平台目前不在控制台落库保存单次 API 请求明细。您可通过每次响应头中的{" "}
                      <code className="font-mono text-primary">X-RateLimit-Limit</code>、
                      <code className="font-mono text-primary">X-RateLimit-Remaining</code> 与{" "}
                      <code className="font-mono text-primary">X-RateLimit-Reset</code> 实时监控调用配额。
                    </p>
                  </div>
                </div>

                <div className="pt-2 flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setActiveTab("docs")}
                    className="rounded-xl border-orange-200 text-xs font-semibold hover:bg-orange-50"
                  >
                    查看接口速查
                  </Button>
                </div>
              </section>

              <section className={`${glass.surface} ${styles.panel} p-5 flex flex-col justify-between space-y-4`}>
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-orange-100/70">
                    <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <PackageCheck className="h-4 w-4 text-primary" />
                      最近 API 订单
                    </h2>
                    <span className="text-xs text-slate-400">可查单提取交付内容</span>
                  </div>

                  <div className="overflow-x-auto mt-2">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="text-slate-400 border-b border-slate-100">
                          <th className="py-2.5 px-3 font-normal">商品</th>
                          <th className="py-2.5 px-3 font-normal text-right">金额</th>
                          <th className="py-2.5 px-3 font-normal">创建时间</th>
                          <th className="py-2.5 px-3 font-normal text-right">状态</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {apiOrders.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-10 text-center text-xs text-slate-400">
                              暂无标记为 API 来源的订单记录；普通站内下单也可凭订单号通过 GET /api/v1/orders/&#123;orderNo&#125; 查询。
                            </td>
                          </tr>
                        ) : (
                          apiOrders.slice(0, 10).map((item) => (
                            <tr key={item.id} className="hover:bg-orange-50/40 transition-colors">
                              <td className="py-2.5 px-3">
                                <div className="font-medium text-slate-800 max-w-[200px] truncate">{item.productName}</div>
                                <div className="text-[10px] font-mono text-slate-400">{item.orderNo}</div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-bold text-slate-900 font-mono">
                                ¥{item.amount.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                                {item.createdAt.slice(5, 16)}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                                  {item.status}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setActiveTab("orders")}
                    className="rounded-xl border-orange-200 text-xs font-semibold hover:bg-orange-50"
                  >
                    查看全部订单
                  </Button>
                </div>
              </section>
            </div>
          )}

          {/* 2. 调用记录 Tab：诚实说明暂无服务端日志留存 */}
          {apiStatus === "approved" && activeTab === "calls" && (
            <section className={`${glass.surface} ${styles.panel} p-6 space-y-4`}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-orange-100/70 pb-4">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Activity className="h-4 w-4 text-primary" />
                    接口调用日志说明
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">当前版本暂未开启服务端请求日志留存</p>
                </div>
                <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                  服务端暂未落库日志
                </span>
              </div>

              <div className="rounded-2xl border border-dashed border-orange-200 bg-orange-50/40 p-6 text-center space-y-3">
                <Activity className="mx-auto h-7 w-7 text-orange-400" />
                <div className="text-sm font-bold text-slate-800">暂无服务端调用记录留存</div>
                <p className="mx-auto max-w-xl text-xs leading-6 text-slate-600">
                  平台当前未持久化商户单次 <code className="font-mono">/api/v1/*</code> 请求流水，因此不会在此展示历史调用明细。请在您自己的服务端 HTTP 客户端记录脱敏后的请求耗时、状态码以及平台返回的{" "}
                  <code className="font-mono">X-RateLimit-Limit</code> / <code className="font-mono">X-RateLimit-Remaining</code> / <code className="font-mono">Retry-After</code> 响应头，严禁在日志中明文保存 <code className="font-mono">AppSecret</code> 或卡密内容。
                </p>
                <div className="pt-1">
                  <Link
                    href="/api-docs#rate-limits"
                    onClick={(event) => navigateWithPanelMorph(event, "/api-docs#rate-limits")}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    查看限流头与监控最佳实践
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </section>
          )}

          {/* 3. API 订单 Tab */}
          {apiStatus === "approved" && activeTab === "orders" && (
            <section className={`${glass.surface} ${styles.panel} overflow-hidden space-y-4 p-5`}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-orange-100/70 pb-4">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <PackageCheck className="h-4 w-4 text-primary" />
                    API 开放订单明细
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">展示标记为开放 API 来源的订单；您名下全部订单均支持通过查单接口查询状态与卡密</p>
                </div>

                <div className="flex items-center gap-3">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <Input
                      value={ordersSearch}
                      onChange={(e) => {
                        setOrdersSearch(e.target.value);
                        setOrdersPage(1);
                      }}
                      placeholder="搜索订单号或商品..."
                      className="h-8 w-44 rounded-lg pl-8 text-xs bg-white"
                    />
                  </div>
                  <select
                    aria-label="每页显示条数"
                    value={ordersPageSize}
                    onChange={(e) => {
                      setOrdersPageSize(Number(e.target.value));
                      setOrdersPage(1);
                    }}
                    className="h-8 rounded-lg border border-orange-200 bg-white px-2.5 text-xs font-medium text-slate-700 shadow-2xs"
                  >
                    <option value={10}>10 条/页</option>
                    <option value={20}>20 条/页</option>
                    <option value={50}>50 条/页</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/80 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 font-semibold">创建时间</th>
                      <th className="px-4 py-3 font-semibold">订单号</th>
                      <th className="px-4 py-3 font-semibold">商品名称</th>
                      <th className="px-4 py-3 font-semibold">实付金额</th>
                      <th className="px-4 py-3 font-semibold">交付状态</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {pagedOrders.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-xs text-slate-400">
                          暂无 API 订单记录
                        </td>
                      </tr>
                    ) : (
                      pagedOrders.map((ord) => (
                        <tr key={ord.id} className="hover:bg-orange-50/30 transition-colors">
                          <td className="px-4 py-3 text-slate-500 font-mono">{ord.createdAt}</td>
                          <td className="px-4 py-3 font-mono font-bold text-slate-900">{ord.orderNo}</td>
                          <td className="px-4 py-3 font-medium text-slate-800">{ord.productName}</td>
                          <td className="px-4 py-3 font-mono font-bold text-primary">¥{ord.amount.toFixed(2)}</td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                              {ord.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
                <div>共 {filteredOrders.length} 个订单 · 第 {ordersPage} / {totalOrdersPages} 页</div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs rounded-lg"
                    disabled={ordersPage <= 1}
                    onClick={() => setOrdersPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="mr-0.5 h-3.5 w-3.5" /> 上一页
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs rounded-lg"
                    disabled={ordersPage >= totalOrdersPages}
                    onClick={() => setOrdersPage((p) => Math.min(totalOrdersPages, p + 1))}
                  >
                    下一页 <ChevronRight className="ml-0.5 h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </section>
          )}

          {/* 4. 接口文档速查：与真实已上线 4 个 /api/v1/* 完全零漂移 */}
          {((apiStatus === "approved" && activeTab === "docs") || (apiStatus !== "approved" && viewingDocsWhileUnapproved)) && (
            <div className="space-y-6">
              <section className={`${glass.surface} ${styles.panel} p-6`}>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-orange-100/90 px-2.5 py-0.5 text-[11px] font-semibold text-orange-700">
                      <Sparkles className="h-3 w-3" />
                      开放平台 API v1 实时契约 · AI-Ready
                    </div>
                    <h2 className="text-base font-bold text-slate-900">
                      完整开发文档、OpenAPI 3.1 与 AI 一键接入上下文
                    </h2>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      当前公网已上线 <strong>4 个通用 Bearer REST v1 查询接口</strong>（资产、商品目录、商品详情与 SKU、订单与交付查询）、<strong>1 个免鉴权接码短链</strong>（<code>/api/otp/&#123;token&#125;</code>），以及<strong>原生异次元发卡 (V3.1.2 重构后全新版) 货源对接协议</strong>（<code>/shared/*</code>，免改源码直接对接自动发货商品）。
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Link
                      href="/api-docs"
                      onClick={(event) => navigateWithPanelMorph(event, "/api-docs")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-primary/90 active:scale-[0.98]"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      打开完整开发文档
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2 text-xs">
                  <Link href="/api-docs#v1-endpoints" onClick={(event) => navigateWithPanelMorph(event, "/api-docs#v1-endpoints")} className="rounded-lg border border-slate-200 bg-white/80 px-2.5 py-1 font-medium text-slate-700 transition hover:border-orange-300 hover:bg-orange-50/60 hover:text-orange-700">
                    REST API v1 详情 →
                  </Link>
                  <Link href="/api-docs#api-otp-proxy" onClick={(event) => navigateWithPanelMorph(event, "/api-docs#api-otp-proxy")} className="rounded-lg border border-slate-200 bg-white/80 px-2.5 py-1 font-medium text-slate-700 transition hover:border-orange-300 hover:bg-orange-50/60 hover:text-orange-700">
                    API 接码短链 →
                  </Link>
                  <a href="/api-docs/openapi.json" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white/80 px-2.5 py-1 font-medium text-slate-700 transition hover:border-orange-300 hover:bg-orange-50/60 hover:text-orange-700">
                    <FileCode2 className="h-3 w-3" />
                    OpenAPI 3.1 JSON
                  </a>
                  <a href="/api-docs/llms.txt" target="_blank" rel="noopener noreferrer" className="rounded-lg border border-slate-200 bg-white/80 px-2.5 py-1 font-medium text-slate-700 transition hover:border-orange-300 hover:bg-orange-50/60 hover:text-orange-700">
                    llms.txt (AI 上下文)
                  </a>
                </div>
              </section>

              {/* 异次元发卡 V3.1.2 零代码一键对接指南 */}
              <section className={`${glass.surface} ${styles.panel} border-emerald-200/80 bg-gradient-to-br from-emerald-50/70 via-white to-orange-50/40 p-6 space-y-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-emerald-600" />
                    <h2 className="text-base font-bold text-slate-900">
                      异次元发卡 (V3.1.2) 零代码一键对接指南
                    </h2>
                  </div>
                  <span className="text-xs font-semibold rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-emerald-700">
                    /shared/* · 已上线
                  </span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 text-xs text-slate-700">
                  <div className="rounded-xl border border-emerald-100 bg-white/85 px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500">1. 选择对接协议</div>
                    <div className="mt-0.5 font-bold text-emerald-700">异次元(V3.1.2 重构后全新版)</div>
                  </div>
                  <div className="rounded-xl border border-emerald-100 bg-white/85 px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500">2. 货源网址（勿加 /api/v1）</div>
                    <div className="mt-0.5 font-mono font-bold text-slate-900">https://www.jianlian.shop</div>
                  </div>
                  <div className="rounded-xl border border-emerald-100 bg-white/85 px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-500">3. 对接 ID（app_id）</div>
                      <div className="mt-0.5 font-mono font-bold text-slate-900 truncate">{appId || "MCH_EXAMPLE001"}</div>
                    </div>
                    {appId ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2 text-[11px] shrink-0"
                        onClick={() => {
                          void navigator.clipboard.writeText(appId);
                          toast.success("已复制 AppID");
                        }}
                      >
                        复制
                      </Button>
                    ) : null}
                  </div>
                  <div className="rounded-xl border border-emerald-100 bg-white/85 px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500">4. 对接密钥（app_key）</div>
                    <div className="mt-0.5 font-mono font-bold text-slate-900">填写您的 AppSecret (jl_live_...)</div>
                  </div>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  <strong>前置与边界说明：</strong>请先在「安全设置」中添加您的异次元服务器公网 IP 白名单，并确保本站余额充足。仅开放<strong>自动发货类商品</strong>（不含人工代充、手机/邮箱接码与充值商品），单笔上限 <strong>50 件</strong>；扣款秒发卡密、重复请求号幂等防重、确定性发货失败自动全额退回余额。
                </p>
              </section>

              {/* 通用接入规范 */}
              <section className={`${glass.surface} ${styles.panel} p-6 space-y-4`}>
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-primary" />
                    通用接入规范（真实生产契约）
                  </h2>
                  <span className="text-xs font-semibold rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-emerald-700">
                    v1.0 · 已上线
                  </span>
                </div>
                <div className="text-xs text-slate-600 space-y-2 leading-relaxed">
                  <p>• <strong>双头鉴权</strong>：所有 <code>/api/v1/*</code> 请求必须同时携带 <code>Authorization: Bearer &lt;AppSecret&gt;</code> 与 <code>X-Merchant-Id: &lt;AppID&gt;</code>（不支持 Cookie 降级）。</p>
                  <p>• <strong>通用封包</strong>：统一返回 UTF-8 JSON：<code>{`{ "code": 200, "message": "success", "timestamp": 1767225600000, "data": ... }`}</code>（<code>timestamp</code> 为 <strong>13 位毫秒级</strong> Unix 时间戳）。</p>
                  <p>• <strong>限流与重试头</strong>：单商户 <strong>60 次 / 分钟</strong>，响应头附带 <code>X-RateLimit-Limit</code>、<code>X-RateLimit-Remaining</code>、<code>X-RateLimit-Reset</code>；触发 429 时额外附带 <code>Retry-After</code> 与 <code>retryAfter</code>。</p>
                </div>
              </section>

              {/* 接口 1: GET /api/v1/user/assets */}
              <section className={`${glass.surface} ${styles.panel} p-6 space-y-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-sky-100 px-2.5 py-1 text-xs font-bold text-sky-700 font-mono">GET</span>
                    <code className="text-sm font-bold font-mono text-slate-900">/api/v1/user/assets</code>
                  </div>
                  <span className="text-xs text-slate-500 font-medium">1. 查询商户余额、白名单状态与限流配额（camelCase）</span>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 text-xs font-mono text-slate-300 overflow-x-auto">
                  <pre>{`{
  "code": 200,
  "message": "success",
  "timestamp": 1767225600000,
  "data": {
    "userId": "00000000-0000-4000-8000-000000000001",
    "email": "merchant@example.com",
    "appId": "${appId || "MCH_EXAMPLE001"}",
    "balance": 500.00,
    "currency": "CNY",
    "accountStatus": "active",
    "ipWhitelistEnforced": true,
    "rateLimit": {
      "limitPerMinute": 60,
      "remaining": 59
    }
  }
}`}</pre>
                </div>
              </section>

              {/* 接口 2: GET /api/v1/products */}
              <section className={`${glass.surface} ${styles.panel} p-6 space-y-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-sky-100 px-2.5 py-1 text-xs font-bold text-sky-700 font-mono">GET</span>
                    <code className="text-sm font-bold font-mono text-slate-900">/api/v1/products</code>
                  </div>
                  <span className="text-xs text-slate-500 font-medium">2. 查询在售商品列表（支持 page / limit / delivery_type / include_sold_out）</span>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 text-xs font-mono text-slate-300 overflow-x-auto">
                  <pre>{`{
  "code": 200,
  "message": "success",
  "timestamp": 1767225600000,
  "data": [
    {
      "id": "00000000-0000-4000-8000-000000000101",
      "name": "Google Play 礼品卡（日本区）",
      "slug": "google-play-japan",
      "price": 23.96,
      "original_price": null,
      "currency": "CNY",
      "stock": 149,
      "status": "active",
      "delivery_type": "automatic",
      "has_skus": true,
      "image_url": "https://www.jianlian.shop/assets/giftcard-example.png",
      "description": "自动秒发兑换码"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 500,
    "total": 1,
    "total_pages": 1,
    "has_more": false
  }
}`}</pre>
                </div>
              </section>

              {/* 接口 3: GET /api/v1/products/{identifier} */}
              <section className={`${glass.surface} ${styles.panel} p-6 space-y-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-sky-100 px-2.5 py-1 text-xs font-bold text-sky-700 font-mono">GET</span>
                    <code className="text-sm font-bold font-mono text-slate-900">/api/v1/products/&#123;identifier&#125;</code>
                  </div>
                  <span className="text-xs text-slate-500 font-medium">3. 按 UUID 或脱敏 slug 获取商品详情与全部子规格 skus[]</span>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 text-xs font-mono text-slate-300 overflow-x-auto">
                  <pre>{`{
  "code": 200,
  "message": "success",
  "timestamp": 1767225600000,
  "data": {
    "id": "00000000-0000-4000-8000-000000000101",
    "name": "Google Play 礼品卡（日本区）",
    "slug": "google-play-japan",
    "price": 23.96,
    "original_price": null,
    "currency": "CNY",
    "stock": 99,
    "status": "active",
    "delivery_type": "automatic",
    "has_skus": true,
    "image_url": "https://www.jianlian.shop/assets/giftcard-example.png",
    "description": "自动秒发兑换码",
    "skus": [
      {
        "id": "00000000-0000-4000-8000-000000000201",
        "sku_code": "JL-GC-GOOGLE-PLAY-JAPAN-500",
        "sku_title": "500 JPY",
        "price": 23.96,
        "stock": 99,
        "status": "active",
        "sort_order": 1
      }
    ]
  }
}`}</pre>
                </div>
              </section>

              {/* 接口 4: GET /api/v1/orders/{orderNo} */}
              <section className={`${glass.surface} ${styles.panel} p-6 space-y-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-sky-100 px-2.5 py-1 text-xs font-bold text-sky-700 font-mono">GET</span>
                    <code className="text-sm font-bold font-mono text-slate-900">/api/v1/orders/&#123;orderNo&#125;</code>
                  </div>
                  <span className="text-xs text-slate-500 font-medium">4. 查询订单状态、已交付卡密 cards[] / deliveries[] 及实物物流 logistics</span>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 text-xs font-mono text-slate-300 overflow-x-auto">
                  <pre>{`{
  "code": 200,
  "message": "success",
  "timestamp": 1767225600000,
  "data": {
    "id": "00000000-0000-4000-8000-000000000301",
    "order_no": "JL202601010000000001",
    "status": "delivered",
    "payment_status": "paid",
    "fulfillment_status": "delivered",
    "total_amount": 23.96,
    "currency": "CNY",
    "paid_at": "2026-01-01T00:00:30+00:00",
    "created_at": "2026-01-01T00:00:00+00:00",
    "updated_at": "2026-01-01T00:00:45+00:00",
    "items": [
      {
        "id": "00000000-0000-4000-8000-000000000401",
        "product_id": "00000000-0000-4000-8000-000000000101",
        "sku_id": "00000000-0000-4000-8000-000000000201",
        "product_name": "Google Play 礼品卡（日本区）",
        "sku_title": "500 JPY",
        "quantity": 1,
        "unit_price": 23.96,
        "line_total": 23.96,
        "delivery_type": "automatic",
        "delivery_status": "delivered"
      }
    ],
    "cards": ["EXAMPLE-PIN-XXXX-YYYY"],
    "deliveries": [
      {
        "id": "00000000-0000-4000-8000-000000000501",
        "order_item_id": "00000000-0000-4000-8000-000000000401",
        "delivery_status": "delivered",
        "content": "EXAMPLE-PIN-XXXX-YYYY",
        "delivery_note": null,
        "delivered_at": "2026-01-01T00:00:40+00:00"
      }
    ],
    "logistics": null
  }
}`}</pre>
                </div>
              </section>

              {/* 预约定制说明 */}
              <section className="rounded-2xl border border-amber-200/90 bg-amber-50/70 p-4 text-xs leading-6 text-amber-950 flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <strong>范围声明：</strong>
                  自动下单（<code className="font-mono">POST /api/v1/orders/create</code>）、Webhook 异步回调、独角兽（<code className="font-mono">/api/v1/upstream/*</code>）及异次元（AcgFaka）网关目前属于<strong>预约定制协议</strong>，暂未在公网开放（直接调用返回 <code className="font-mono">404</code>）。如需评估定制接入，请联系在线客服。
                </div>
              </section>
            </div>
          )}

          {/* 5. 安全设置：准确呈现 IP 白名单三态机制 */}
          {apiStatus === "approved" && activeTab === "security" && (
            <div className="space-y-5">
              <section className={`${glass.surface} ${styles.panel} p-6 space-y-5`}>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <ShieldCheck className="h-5 w-5 text-primary" />
                      服务器 IP 白名单管控
                    </h2>
                    <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                      <strong>为保障商户凭证安全，IP 白名单由平台管理员统一审核维护，商户不可在此自助修改。</strong>
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700 shrink-0">
                    <Lock className="h-3.5 w-3.5" />
                    后台风控托管
                  </span>
                </div>

                {/* 当前三态状态横幅 */}
                {whitelistState === "all_disabled" ? (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4 text-xs leading-6 text-rose-900">
                    <div className="font-bold">当前状态：白名单已全部停用（Fail-Closed 拦截中）</div>
                    <p className="mt-1">
                      您名下曾配置白名单条目，但目前均处于停用状态。依据安全原则，所有 API 请求当前均会被拒绝（HTTP <code className="font-mono">403</code>），请联系在线客服恢复或更新出口 IP。
                    </p>
                  </div>
                ) : whitelistState === "unconfigured" ? (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4 text-xs leading-6 text-rose-900">
                    <div className="font-bold">当前状态：尚未配置固定出口 IP 白名单（Fail-Closed 拦截中）</div>
                    <p className="mt-1">
                      依据服务端安全策略，商户必须至少绑定 <strong>1 条有效公网 IP / CIDR</strong> 后方可调用 <code className="font-mono">/api/v1/*</code>，未配置时所有请求均将返回 HTTP <code className="font-mono">403</code>。请联系在线客服添加出口 IP。
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/75 p-4 text-xs leading-6 text-emerald-950">
                    <div className="font-bold">当前状态：白名单严格生效中（共 {whitelistIps.length} 条有效规则）</div>
                    <p className="mt-1">
                      服务端仅放行下方列表中的来源 IP / CIDR 请求，其余来源将直接返回 HTTP <code className="font-mono">403</code>。
                    </p>
                  </div>
                )}

                <div className="rounded-2xl border border-orange-100 bg-orange-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                    <span>当前授权公网 IP 列表 ({whitelistIps.length} 个)</span>
                  </div>
                  {whitelistIps.length > 0 ? (
                    <div className="space-y-2">
                      {whitelistIps.map((ip, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded-xl border border-white/80 bg-white/90 px-4 py-2.5 text-xs font-mono shadow-2xs"
                        >
                          <div className="flex items-center gap-2">
                            <Server className="h-4 w-4 text-emerald-600" />
                            <span className="font-bold text-slate-800">{ip}</span>
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="h-3 w-3" />
                            已加白 · 运行中
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-orange-200 bg-white/60 p-6 text-center text-xs text-slate-500">
                      {whitelistState === "all_disabled"
                        ? "所有历史白名单已被停用，请联系在线客服重新启用或添加新出口 IP。"
                        : "暂未绑定固定出口 IP 白名单，请联系在线客服为您添加服务器公网 IP。"}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-bold text-slate-800">如需新增、变更或停用服务器出口 IP？</div>
                    <div className="text-slate-500">请携带商户 AppID 与目标公网 IP / CIDR 联系在线客服，支持 IPv4 单 IP / /24~/32 及 IPv6 单 IP / /64~/128。</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={openPublicSupport}
                      className="rounded-xl border-orange-200 text-xs font-semibold hover:bg-orange-50"
                    >
                      <MessageCircle className="mr-1.5 h-3.5 w-3.5 text-primary" />
                      联系在线客服
                    </Button>
                    <button
                      type="button"
                      onClick={() => {
                        runPanelMorphSwitch(() => setActiveTab("docs"));
                      }}
                      className="inline-flex items-center gap-1 text-primary hover:underline font-semibold shrink-0 ml-2 cursor-pointer"
                    >
                      <span>接口速查</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
                <h3 className="text-sm font-bold text-slate-900">密钥与白名单三态风控规范</h3>
                <ul className="list-disc pl-5 text-xs text-slate-600 space-y-1.5 leading-relaxed">
                  <li><strong>态 1（已配置有效 IP）</strong>：服务端严格校验来源公网 IP（支持 IPv4 单 IP / <code>/24~/32</code> 与 IPv6 单 IP / <code>/64~/128</code>），非白名单直接返回 <code>403</code>。</li>
                  <li><strong>态 2（尚未配置白名单 · Fail-Closed）</strong>：必须至少绑定 1 条有效公网 IP / CIDR；未配置时服务端拒绝调用并返回 <code>403</code>。</li>
                  <li><strong>态 3（白名单全部停用 · Fail-Closed）</strong>：若名下白名单记录被全部停用，系统将拒绝全部调用并返回 <code>403</code>，避免误放行。</li>
                  <li>严禁在前端网页、小程序、客户端安装包或公开 Git 仓库中硬编码 <code>AppSecret</code>。</li>
                </ul>
              </section>
            </div>
          )}
        </div>
      ) : null}

      {/* 重置密钥二次确认弹窗 */}
      <Dialog open={resetDialogOpen} onOpenChange={(open) => { if (!resettingKey) setResetDialogOpen(open); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              确认重置商户密钥 (AppSecret)？
            </DialogTitle>
            <DialogDescription className="text-xs leading-6 text-slate-600 pt-1">
              重置后将立即签发新的 <code className="font-mono font-semibold text-slate-800">jl_live_...</code> 明文密钥，且<strong>没有双密钥过渡期</strong>：
            </DialogDescription>
          </DialogHeader>
          <ul className="list-disc space-y-1.5 pl-5 text-xs leading-5 text-slate-600">
            <li>旧密钥会在保存瞬间立即失效，仍在使用旧密钥的线上服务将立刻收到 <code className="font-mono text-rose-700">401</code>。</li>
            <li>新密钥仅在当前页面明文展示一次，刷新或离开后只保留脱敏前缀，请及时更新服务端环境变量。</li>
          </ul>
          <DialogFooter className="pt-2 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={resettingKey}
              onClick={() => setResetDialogOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={resettingKey}
              data-testid="account-api-confirm-reset-secret-btn"
              onClick={() => void handleConfirmResetKey()}
              className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
            >
              {resettingKey ? "正在重置..." : "确认重置并作废旧密钥"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
