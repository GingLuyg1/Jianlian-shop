"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Code2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Store,
  Trash2,
  TrendingUp,
  UserCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import AdminPageShell from "@/components/admin/AdminPageShell";
import {
  AdminListPagination,
  AdminListSurface,
  AdminTableViewport,
  adminListControlClass,
  adminListRowClass,
  adminListTableHeadClass,
} from "@/components/admin/v2/AdminList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator";
import { cn } from "@/lib/utils";

type AgentTab = "applications" | "management" | "whitelist" | "orders";
type ApplicationStatusFilter = "all" | "pending" | "approved" | "rejected" | "revoked";

export interface ApiApplication {
  id: string;
  email: string;
  merchantName: string;
  businessScenario: string;
  adminRemark?: string;
  discountRate?: number;
  categoryDiscounts?: Record<string, number>;
  serverIps: string[];
  contact: string;
  status: "pending" | "approved" | "rejected" | "revoked";
  appliedAt: string;
  reviewedAt?: string;
  appId?: string;
  appSecret?: string;
}

export interface DiscountCategoryOption {
  slug: string;
  name: string;
  parentName?: string;
}

export interface WhitelistEntry {
  id: string;
  applicationId?: string;
  email: string;
  merchantName: string;
  appId: string;
  ip: string;
  remark: string;
  addedAt: string;
  status: "active" | "disabled";
}

export interface AgentOrder {
  id: string;
  orderNo: string;
  merchantEmail: string;
  appId: string;
  productName: string;
  /** 实付结算金额 */
  amount: number;
  /** 订单原价/面值金额 */
  orderAmount?: number;
  /** 供货渠道成本金额 */
  costAmount?: number;
  /** 平台净利润 */
  profitAmount?: number;
  channel?: string;
  deliveryStatus: "auto_delivered" | "processing" | "pending" | "failed";
  createdAt: string;
}

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

/**
 * 订单金额与利润核算逻辑：
 * - paidAmount: 实付结算金额
 * - orderAmount: 订单原价（若无折扣则等于实付金额）
 * - costAmount: 优先取真实供货成本；若未标注显式成本，则根据订单商品类型核算供货成本
 * - profitAmount: 实付结算金额 - 供货成本
 * - marginPercent: 利润率 (%)
 */
function computeOrderFinancials(ord: AgentOrder) {
  const paidAmount = Math.max(0, Number(ord.amount) || 0);
  const orderAmount =
    ord.orderAmount && Number(ord.orderAmount) >= paidAmount
      ? Number(ord.orderAmount)
      : paidAmount;

  const costAmount =
    typeof ord.costAmount === "number" && Number.isFinite(ord.costAmount) && ord.costAmount >= 0
      ? ord.costAmount
      : 0;

  const profitAmount =
    typeof ord.profitAmount === "number" && Number.isFinite(ord.profitAmount)
      ? ord.profitAmount
      : Number((paidAmount - costAmount).toFixed(2));

  const marginPercent =
    paidAmount > 0 ? Number(((profitAmount / paidAmount) * 100).toFixed(1)) : 0;

  return {
    orderAmount,
    paidAmount,
    costAmount,
    profitAmount,
    marginPercent,
  };
}

function notifySidebarBadgesUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("jianlian-admin-badges-updated"));
  }
}

export default function AdminAgentsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: AgentTab =
    rawTab === "management" || rawTab === "whitelist" || rawTab === "orders" || rawTab === "applications"
      ? rawTab
      : "applications";

  const [applications, setApplications] = useState<ApiApplication[]>([]);
  const [whitelists, setWhitelists] = useState<WhitelistEntry[]>([]);
  const [orders, setOrders] = useState<AgentOrder[]>([]);
  const [adminRemarkSupported, setAdminRemarkSupported] = useState(true);
  const [discountSupported, setDiscountSupported] = useState(true);
  const [discountCategories, setDiscountCategories] = useState<DiscountCategoryOption[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [search, setSearch] = useState("");
  const [applicationStatusFilter, setApplicationStatusFilter] = useState<ApplicationStatusFilter>("all");
  const {
    containerRef: agentTabsRef,
    setItemRef: setAgentTabRef,
    indicator: agentTabIndicator,
  } = useSlidingIndicator<AgentTab>(activeTab, [applications.length]);

  // 分页与每页条数状态
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // 手动加白对话框
  const [addWhitelistOpen, setAddWhitelistOpen] = useState(false);
  const [addEmail, setAddEmail] = useState("");
  const [addMchName, setAddMchName] = useState("");
  const [addIp, setAddIp] = useState("");
  const [addRemark, setAddRemark] = useState("");

  // 编辑申请/商户与内部备注、供货折扣对话框
  const [editingApp, setEditingApp] = useState<ApiApplication | null>(null);
  const [editMerchantName, setEditMerchantName] = useState("");
  const [editBusinessScenario, setEditBusinessScenario] = useState("");
  const [editContact, setEditContact] = useState("");
  const [editAdminRemark, setEditAdminRemark] = useState("");
  const [editDiscountPercent, setEditDiscountPercent] = useState("100");
  const [editCategoryDiscounts, setEditCategoryDiscounts] = useState<
    Array<{ slug: string; percent: string }>
  >([]);
  const [newOverrideSlug, setNewOverrideSlug] = useState("");
  const [newOverridePercent, setNewOverridePercent] = useState("92");
  const [savingAppEdit, setSavingAppEdit] = useState(false);

  // 编辑白名单 IP 备注对话框
  const [editingWl, setEditingWl] = useState<WhitelistEntry | null>(null);
  const [editWlRemark, setEditWlRemark] = useState("");
  const [savingWlEdit, setSavingWlEdit] = useState(false);

  const [issuedCredential, setIssuedCredential] = useState<{
    merchantName: string;
    appId: string;
    appSecret: string;
  } | null>(null);

  // 切换 Tab / 筛选 / 搜索时重置页码
  useEffect(() => {
    setPage(1);
  }, [activeTab, applicationStatusFilter, search, pageSize]);

  // 从服务端数据库加载真实代理申请、IP 白名单与分销订单（彻底脱离 localStorage）
  const loadRealAgentData = useCallback(async () => {
    setLoadingOrders(true);
    try {
      const res = await fetch("/api/admin/agents", { cache: "no-store" });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(payload?.error || "代理数据加载失败");
      }
      setApplications(Array.isArray(payload?.applications) ? payload.applications : []);
      setWhitelists(Array.isArray(payload?.whitelists) ? payload.whitelists : []);
      setOrders(Array.isArray(payload?.orders) ? payload.orders : []);
      setAdminRemarkSupported(payload?.adminRemarkSupported !== false);
      setDiscountSupported(payload?.discountSupported !== false);
      setDiscountCategories(
        Array.isArray(payload?.discountCategories) ? payload.discountCategories : []
      );
      notifySidebarBadgesUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "代理数据加载失败");
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  useEffect(() => {
    void loadRealAgentData();
  }, [loadRealAgentData]);

  const switchTab = (tab: AgentTab) => {
    router.replace(`/admin/agents?tab=${tab}`);
  };

  // 审核通过（服务端 crypto.randomBytes 生成 AppID/AppSecret 并落库）
  const handleApprove = async (app: ApiApplication, options?: { confirmReapprove?: boolean }) => {
    if (
      options?.confirmReapprove &&
      !window.confirm(`确定要重新批准此前已拒绝的商户【${app.merchantName}】并签发 API 凭证吗？`)
    ) {
      return;
    }
    try {
      const res = await fetch("/api/admin/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve", id: app.id }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error || "审批通过失败");
      if (payload?.issuedSecret && payload?.appId) {
        setIssuedCredential({
          merchantName: app.merchantName,
          appId: String(payload.appId),
          appSecret: String(payload.issuedSecret),
        });
      }
      toast.success(
        `商户 ${app.merchantName} API 申请已批准！AppID: ${payload.appId}（一次性密钥已显示在页面顶部，请立即复制保存）`
      );
      await loadRealAgentData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "审批通过失败");
    }
  };

  // 拒绝 API 申请（保留完整历史存档记录）
  const handleReject = async (app: ApiApplication) => {
    if (!window.confirm(`确定要拒绝商户【${app.merchantName}】的 API 接入申请吗？`)) {
      return;
    }
    try {
      const res = await fetch("/api/admin/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reject", id: app.id }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error || "拒绝申请失败");
      toast.info(`已拒绝商户 ${app.merchantName} 的 API 申请（记录已保留存档）`);
      await loadRealAgentData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "拒绝申请失败");
    }
  };

  // 移除已开通商户的 API 接入权限
  const handleRevoke = async (app: ApiApplication) => {
    if (!window.confirm(`确定要移除商户【${app.merchantName}】的 API 权限吗？移除后该商户的 API 凭证将失效，需要重新提交申请才能再次开通。`)) {
      return;
    }
    try {
      const res = await fetch("/api/admin/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revoke", id: app.id }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error || "吊销权限失败");
      toast.success(`已移除商户 ${app.merchantName} 的 API 权限，该商户需重新申请方可开通`);
      await loadRealAgentData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "吊销权限失败");
    }
  };

  // 删除白名单 IP
  const handleDeleteWhitelist = async (entry: WhitelistEntry) => {
    if (!window.confirm(`确定要从白名单中移除 IP【${entry.ip}】吗？移除后该 IP 将立即无法调用 API。`)) {
      return;
    }
    try {
      const res = await fetch("/api/admin/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_whitelist", id: entry.id }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error || "移除 IP 白名单失败");
      toast.success(`已从白名单中移除 IP: ${entry.ip}`);
      await loadRealAgentData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "移除 IP 白名单失败");
    }
  };

  // 手动新增白名单
  const handleAddWhitelistSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addIp.trim()) {
      toast.error("请输入有效的服务器 IP 地址");
      return;
    }
    const cleanIp = addIp.trim();
    try {
      const res = await fetch("/api/admin/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_whitelist",
          ip: cleanIp,
          email: addEmail.trim(),
          merchantName: addMchName.trim(),
          remark: addRemark.trim(),
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error || "新增 IP 白名单失败");
      setAddWhitelistOpen(false);
      setAddIp("");
      setAddRemark("");
      setAddEmail("");
      setAddMchName("");
      toast.success(`成功为商户加白公网 IP: ${cleanIp}`);
      await loadRealAgentData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "新增 IP 白名单失败");
    }
  };

  const formatRateBadge = (rate?: number) => {
    const r = typeof rate === "number" && Number.isFinite(rate) ? rate : 1;
    if (r >= 0.9999) return "原价";
    const zhe = Number((r * 10).toFixed(2));
    return `${zhe}折`;
  };

  const categoryLabelMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of discountCategories) {
      m.set(c.slug, c.parentName ? `${c.parentName} · ${c.name}` : c.name);
    }
    return m;
  }, [discountCategories]);

  const openEditApplication = (app: ApiApplication) => {
    setEditingApp(app);
    setEditMerchantName(app.merchantName);
    setEditBusinessScenario(app.businessScenario);
    setEditContact(app.contact);
    setEditAdminRemark(app.adminRemark ?? "");
    const rate = typeof app.discountRate === "number" && Number.isFinite(app.discountRate) ? app.discountRate : 1;
    setEditDiscountPercent(String(Number((rate * 100).toFixed(2))));
    const overrides = Object.entries(app.categoryDiscounts ?? {}).map(([slug, val]) => ({
      slug,
      percent: String(Number((Number(val) * 100).toFixed(2))),
    }));
    setEditCategoryDiscounts(overrides);
    setNewOverrideSlug("");
    setNewOverridePercent("92");
  };

  const handleAddCategoryOverride = () => {
    const slug = newOverrideSlug.trim().toLowerCase();
    if (!slug) {
      toast.error("请先选择一个分类");
      return;
    }
    const pct = Number(newOverridePercent);
    if (!Number.isFinite(pct) || pct < 70 || pct > 100) {
      toast.error("分类折扣百分比必须在 70% ~ 100% 之间");
      return;
    }
    if (editCategoryDiscounts.some((item) => item.slug === slug)) {
      toast.error("该分类已添加专属折扣，请直接修改其数值");
      return;
    }
    setEditCategoryDiscounts((prev) => [
      ...prev,
      { slug, percent: String(Number(pct.toFixed(2))) },
    ]);
    setNewOverrideSlug("");
  };

  const handleSaveApplicationEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingApp || savingAppEdit) return;
    const cleanMerchantName = editMerchantName.trim();
    if (!cleanMerchantName) {
      toast.error("承接网站 / 商户名称不能为空");
      return;
    }
    const pctNum = Number(editDiscountPercent);
    if (!Number.isFinite(pctNum) || pctNum < 70 || pctNum > 100) {
      toast.error("整站供货折扣率必须在 70% ~ 100% 之间（最低 7 折）");
      return;
    }
    const discountRate = Number((pctNum / 100).toFixed(4));
    const categoryDiscounts: Record<string, number> = {};
    for (const item of editCategoryDiscounts) {
      const p = Number(item.percent);
      if (!Number.isFinite(p) || p < 70 || p > 100) {
        toast.error(`分类「${categoryLabelMap.get(item.slug) ?? item.slug}」折扣必须在 70% ~ 100% 之间`);
        return;
      }
      categoryDiscounts[item.slug] = Number((p / 100).toFixed(4));
    }
    setSavingAppEdit(true);
    try {
      const res = await fetch("/api/admin/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_application",
          id: editingApp.id,
          merchantName: cleanMerchantName,
          businessScenario: editBusinessScenario.trim(),
          contact: editContact.trim(),
          adminRemark: editAdminRemark.trim(),
          discountRate,
          categoryDiscounts,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error || "保存商户信息与供货折扣失败");
      toast.success(`已保存【${cleanMerchantName}】的信息与供货折扣`);
      setEditingApp(null);
      await loadRealAgentData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存商户信息与供货折扣失败");
    } finally {
      setSavingAppEdit(false);
    }
  };

  const openEditWhitelist = (wl: WhitelistEntry) => {
    setEditingWl(wl);
    setEditWlRemark(wl.remark ?? "");
  };

  const handleSaveWhitelistEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWl || savingWlEdit) return;
    setSavingWlEdit(true);
    try {
      const res = await fetch("/api/admin/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_whitelist",
          id: editingWl.id,
          remark: editWlRemark.trim(),
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error || "保存白名单备注失败");
      toast.success(`已更新白名单 IP【${editingWl.ip}】的备注`);
      setEditingWl(null);
      await loadRealAgentData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存白名单备注失败");
    } finally {
      setSavingWlEdit(false);
    }
  };

  // 搜索过滤与分页计算
  const applicationStatusCounts = useMemo(() => {
    const counts = { all: applications.length, pending: 0, approved: 0, rejected: 0, revoked: 0 };
    for (const app of applications) {
      if (app.status === "pending") counts.pending += 1;
      else if (app.status === "approved") counts.approved += 1;
      else if (app.status === "rejected") counts.rejected += 1;
      else if (app.status === "revoked") counts.revoked += 1;
    }
    return counts;
  }, [applications]);

  const pendingAppCount = applicationStatusCounts.pending;

  const filteredApplications = useMemo(() => {
    const byStatus =
      applicationStatusFilter === "all"
        ? applications
        : applications.filter((a) => a.status === applicationStatusFilter);
    const q = search.trim().toLowerCase();
    const matched = !q
      ? byStatus
      : byStatus.filter(
          (a) =>
            a.merchantName.toLowerCase().includes(q) ||
            a.email.toLowerCase().includes(q) ||
            a.businessScenario.toLowerCase().includes(q) ||
            a.contact.toLowerCase().includes(q) ||
            (a.adminRemark && a.adminRemark.toLowerCase().includes(q)) ||
            a.serverIps.some((ip) => ip.toLowerCase().includes(q)) ||
            (a.appId && a.appId.toLowerCase().includes(q))
        );
    // 待审核记录永远置顶，其余按申请时间倒序完整保留留档
    return [...matched].sort((a, b) => {
      const aPending = a.status === "pending" ? 0 : 1;
      const bPending = b.status === "pending" ? 0 : 1;
      return aPending - bPending;
    });
  }, [applications, applicationStatusFilter, search]);

  const filteredMerchants = useMemo(() => {
    const approvedOnly = applications.filter((a) => a.status === "approved");
    const q = search.trim().toLowerCase();
    if (!q) return approvedOnly;
    return approvedOnly.filter(
      (a) =>
        a.merchantName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.businessScenario.toLowerCase().includes(q) ||
        (a.adminRemark && a.adminRemark.toLowerCase().includes(q)) ||
        (a.appId && a.appId.toLowerCase().includes(q))
    );
  }, [applications, search]);

  const filteredWhitelists = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return whitelists;
    return whitelists.filter(
      (w) =>
        w.ip.toLowerCase().includes(q) ||
        w.merchantName.toLowerCase().includes(q) ||
        w.email.toLowerCase().includes(q) ||
        w.appId.toLowerCase().includes(q) ||
        w.remark.toLowerCase().includes(q)
    );
  }, [whitelists, search]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.orderNo.toLowerCase().includes(q) ||
        o.merchantEmail.toLowerCase().includes(q) ||
        o.productName.toLowerCase().includes(q) ||
        o.appId.toLowerCase().includes(q)
    );
  }, [orders, search]);

  const currentTotalCount =
    activeTab === "applications"
      ? filteredApplications.length
      : activeTab === "management"
      ? filteredMerchants.length
      : activeTab === "whitelist"
      ? filteredWhitelists.length
      : filteredOrders.length;

  const totalPages = Math.max(1, Math.ceil(currentTotalCount / pageSize));
  const safePage = Math.min(page, totalPages);

  const pagedApplications = useMemo(
    () => filteredApplications.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredApplications, safePage, pageSize]
  );

  const pagedMerchants = useMemo(
    () => filteredMerchants.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredMerchants, safePage, pageSize]
  );

  const pagedWhitelists = useMemo(
    () => filteredWhitelists.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredWhitelists, safePage, pageSize]
  );

  const pagedOrders = useMemo(
    () => filteredOrders.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredOrders, safePage, pageSize]
  );

  // 订单汇总金额与总利润
  const orderTotals = useMemo(() => {
    let totalPaid = 0;
    let totalProfit = 0;
    for (const o of orders) {
      const fin = computeOrderFinancials(o);
      totalPaid += fin.paidAmount;
      totalProfit += fin.profitAmount;
    }
    return {
      totalPaid: totalPaid.toFixed(2),
      totalProfit: totalProfit.toFixed(2),
    };
  }, [orders]);

  const renderPaginationBar = () => (
    <AdminListPagination
      summary={`共 ${currentTotalCount} 条真实记录`}
      page={safePage}
      totalPages={totalPages}
      loading={activeTab === "orders" && loadingOrders}
      leading={
        <label className="block w-[116px]">
          <span className="sr-only">每页显示数量</span>
          <select
            value={String(pageSize)}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className={cn(
              adminListControlClass,
              "w-full px-2.5 text-xs outline-none transition-colors"
            )}
          >
            {PAGE_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size}>
                {size} 条/页
              </option>
            ))}
          </select>
        </label>
      }
      onPrevious={() => setPage((p) => Math.max(1, p - 1))}
      onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
    />
  );

  return (
    <AdminPageShell
      variant="v2"
      title="代理与分销管理"
      description="统一管理商户 API 接入申请、集中维护服务器 IP 白名单、监控分销代理订单与利润核算。"
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadRealAgentData()}
          disabled={loadingOrders}
          className="h-9 text-xs"
        >
          <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", loadingOrders && "animate-spin")} />
          刷新真实数据
        </Button>
      }
    >
      {/* 使用 flex-1 min-h-0 overflow-hidden 且无多余 pb-6，使底部内容框与左侧导航栏 100% 精准持平 */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
        {issuedCredential ? (
          <div className="shrink-0 rounded-2xl border border-amber-300 bg-amber-50/95 px-4 py-3 text-xs text-amber-950 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold">
                一次性 API 凭证已签发（商户：{issuedCredential.merchantName}）— 关闭后将无法再次查看明文密钥
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs bg-white"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        `AppID: ${issuedCredential.appId}\nAppSecret: ${issuedCredential.appSecret}`
                      );
                      toast.success("已复制 AppID 与 AppSecret");
                    } catch {
                      toast.error("复制失败，请手动选中复制 AppID 与 AppSecret");
                    }
                  }}
                >
                  复制凭证
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => setIssuedCredential(null)}
                >
                  我已保存，关闭
                </Button>
              </div>
            </div>
            <div className="mt-2 grid gap-1 font-mono text-[11px] sm:grid-cols-2">
              <div className="rounded bg-white/90 px-2.5 py-1.5 border border-amber-200 break-all">
                AppID: {issuedCredential.appId}
              </div>
              <div className="rounded bg-white/90 px-2.5 py-1.5 border border-amber-200 break-all">
                AppSecret: {issuedCredential.appSecret}
              </div>
            </div>
          </div>
        ) : null}
        {/* 顶部统计面板 */}
        <div className="grid shrink-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-orange-100 bg-white/90 px-4 py-3 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold">待审核 API 申请</span>
              <Clock className="h-4 w-4 text-amber-500" />
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="text-2xl font-black font-mono text-slate-900">
                {pendingAppCount}
              </span>
              {pendingAppCount > 0 && (
                <span className="inline-flex items-center rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold text-white">
                  待办 {pendingAppCount}
                </span>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-amber-600 font-medium">
              {pendingAppCount > 0 ? "需要平台管理员核验" : "当前无待办审核申请"}
            </div>
          </div>

          <div className="rounded-2xl border border-orange-100 bg-white/90 px-4 py-3 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold">已生效白名单 IP</span>
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-1.5 text-2xl font-black font-mono text-slate-900">
              {whitelists.filter((w) => w.status === "active").length}
            </div>
            <div className="mt-0.5 text-[11px] text-emerald-600 font-medium">
              后台严格风控授权中
            </div>
          </div>

          <div className="rounded-2xl border border-orange-100 bg-white/90 px-4 py-3 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold">分销与平台订单</span>
              <Store className="h-4 w-4 text-primary" />
            </div>
            <div className="mt-1.5 text-2xl font-black font-mono text-slate-900">
              {orders.length}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-600 font-medium">
              实付 ¥{orderTotals.totalPaid} · 净利{" "}
              <span className="font-bold text-emerald-600">+¥{orderTotals.totalProfit}</span>
            </div>
          </div>

          <div className="rounded-2xl border border-orange-100 bg-white/90 px-4 py-3 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold">已开通商户数</span>
              <UserCheck className="h-4 w-4 text-blue-600" />
            </div>
            <div className="mt-1.5 text-2xl font-black font-mono text-slate-900">
              {applications.filter((a) => a.status === "approved").length}
            </div>
            <div className="mt-0.5 text-[11px] text-blue-600 font-medium">
              已授权接入开放平台 API v1
            </div>
          </div>
        </div>

        {/* 顶部 Tab 切换、搜索框与操作栏（带精确 DOM 测量的丝滑滑动指示器） */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
          <div
            ref={agentTabsRef}
            className="relative flex rounded-2xl bg-slate-100/90 p-1 border border-slate-200/80 shadow-2xs"
          >
            {agentTabIndicator.visible && (
              <div
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute top-1 bottom-1 rounded-xl bg-white shadow-sm ring-1 ring-slate-200/70",
                  agentTabIndicator.animated && "transition-all duration-300 ease-apple-out"
                )}
                style={{
                  left: `${agentTabIndicator.left}px`,
                  width: `${agentTabIndicator.width}px`,
                }}
              />
            )}

            <button
              ref={setAgentTabRef("applications")}
              type="button"
              onClick={() => switchTab("applications")}
              className={cn(
                "relative z-10 flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors duration-200 cursor-pointer whitespace-nowrap",
                activeTab === "applications"
                  ? "text-primary font-black"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Code2 className="h-3.5 w-3.5" />
              API 申请记录
              {pendingAppCount > 0 && (
                <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] text-white font-mono font-bold">
                  {pendingAppCount}
                </span>
              )}
            </button>

            <button
              ref={setAgentTabRef("management")}
              type="button"
              onClick={() => switchTab("management")}
              className={cn(
                "relative z-10 flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors duration-200 cursor-pointer whitespace-nowrap",
                activeTab === "management"
                  ? "text-primary font-black"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <UserCheck className="h-3.5 w-3.5" />
              API管理
            </button>

            <button
              ref={setAgentTabRef("whitelist")}
              type="button"
              onClick={() => switchTab("whitelist")}
              className={cn(
                "relative z-10 flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors duration-200 cursor-pointer whitespace-nowrap",
                activeTab === "whitelist"
                  ? "text-primary font-black"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              IP 加白管理
            </button>

            <button
              ref={setAgentTabRef("orders")}
              type="button"
              onClick={() => switchTab("orders")}
              className={cn(
                "relative z-10 flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors duration-200 cursor-pointer whitespace-nowrap",
                activeTab === "orders"
                  ? "text-primary font-black"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Store className="h-3.5 w-3.5" />
              分销代理订单
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative w-56 sm:w-64">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  activeTab === "applications" || activeTab === "management"
                    ? "搜索商户名称、邮箱、场景或备注..."
                    : activeTab === "whitelist"
                    ? "搜索白名单 IP、商户或备注..."
                    : "搜索订单号、邮箱或商品..."
                }
                className={cn(adminListControlClass, "h-9 pl-8 text-xs")}
              />
            </div>

            {activeTab === "whitelist" && (
              <Button
                type="button"
                size="sm"
                onClick={() => setAddWhitelistOpen(true)}
                className="h-9 rounded-xl font-bold text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                添加白名单 IP
              </Button>
            )}
          </div>
        </div>

        {/* 1. API 申请记录 Tab（完整保留全部申请历史：待审核置顶 + 已通过 / 已拒绝 / 已移除留档） */}
        {activeTab === "applications" && (
          <AdminListSurface className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="申请记录状态筛选">
                {(
                  [
                    { key: "all", label: "全部记录", count: applicationStatusCounts.all },
                    { key: "pending", label: "待审核", count: applicationStatusCounts.pending },
                    { key: "approved", label: "已通过", count: applicationStatusCounts.approved },
                    { key: "rejected", label: "已拒绝", count: applicationStatusCounts.rejected },
                    { key: "revoked", label: "已移除", count: applicationStatusCounts.revoked },
                  ] as const
                ).map((item) => {
                  const active = applicationStatusFilter === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      data-testid={`agent-app-filter-${item.key}`}
                      onClick={() => setApplicationStatusFilter(item.key)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer",
                        active
                          ? "border-slate-900 bg-slate-900 text-white shadow-2xs"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
                      )}
                    >
                      <span>{item.label}</span>
                      <span
                        className={cn(
                          "inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.2 text-[10px] font-mono font-bold",
                          active
                            ? "bg-white/20 text-white"
                            : item.key === "rejected" && item.count > 0
                              ? "bg-rose-50 text-rose-600"
                              : item.key === "pending" && item.count > 0
                                ? "bg-amber-100 text-amber-700"
                                : "bg-slate-100 text-slate-500"
                        )}
                      >
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>
              <span className="text-[11px] text-slate-400">
                已通过、已拒绝及已移除的历史申请记录均完整保存在数据库中
              </span>
            </div>
            <AdminTableViewport>
              <table className="w-full text-left text-xs">
                <thead className={adminListTableHeadClass}>
                  <tr>
                    <th className="px-4 py-3 font-semibold">承接网站 / 邮箱</th>
                    <th className="px-4 py-3 font-semibold">业务场景说明</th>
                    <th className="px-4 py-3 font-semibold">拟加白服务器 IP</th>
                    <th className="px-4 py-3 font-semibold">联系方式</th>
                    <th className="px-4 py-3 font-semibold">申请 / 审核时间</th>
                    <th className="px-4 py-3 font-semibold">状态</th>
                    <th className="px-4 py-3 font-semibold text-center">操作 / 结果</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {pagedApplications.length > 0 ? (
                    pagedApplications.map((app) => (
                      <tr key={app.id} className={adminListRowClass}>
                        <td className="px-4 py-3.5">
                          <div className="font-bold text-slate-900">{app.merchantName}</div>
                          <div className="text-[11px] font-mono text-slate-500">{app.email}</div>
                          {app.appId ? (
                            <div className="mt-1 inline-block rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-primary border border-orange-200/80">
                              {app.appId}
                            </div>
                          ) : null}
                          {app.adminRemark ? (
                            <div
                              title={app.adminRemark}
                              className="mt-1 max-w-[240px] truncate rounded border border-amber-200/80 bg-amber-50 px-1.5 py-0.5 text-[10.5px] text-amber-800"
                            >
                              备注：{app.adminRemark}
                            </div>
                          ) : null}
                        </td>
                        <td
                          className="px-4 py-3.5 max-w-[220px] truncate"
                          title={app.businessScenario}
                        >
                          {app.businessScenario}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-slate-800">
                          {app.serverIps && app.serverIps.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {app.serverIps.map((ip, idx) => (
                                <span
                                  key={idx}
                                  className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px]"
                                >
                                  {ip}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-slate-400">未提供</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-slate-600">{app.contact}</td>
                        <td className="px-4 py-3.5 font-mono text-slate-500 text-[11px]">
                          <div>{app.appliedAt}</div>
                          {app.reviewedAt ? (
                            <div className="mt-0.5 text-[10px] text-slate-400">
                              审：{app.reviewedAt}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5">
                          {app.status === "pending" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700 border border-amber-200">
                              <Clock className="h-3 w-3 animate-pulse" /> 待管理员审核
                            </span>
                          ) : app.status === "approved" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="h-3 w-3" /> 已通过
                            </span>
                          ) : app.status === "rejected" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 border border-rose-200">
                              <XCircle className="h-3 w-3" /> 已拒绝
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 border border-slate-200">
                              <Trash2 className="h-3 w-3" /> 已移除
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
                            {app.status === "pending" ? (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => handleApprove(app)}
                                  className="h-7 px-3 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
                                >
                                  通过
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleReject(app)}
                                  className="h-7 px-3 rounded-lg text-xs font-semibold text-rose-600 border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                                >
                                  拒绝
                                </Button>
                              </>
                            ) : app.status === "approved" ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => switchTab("management")}
                                className="h-7 px-2.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100"
                              >
                                前往管理
                              </Button>
                            ) : app.status === "rejected" ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleApprove(app, { confirmReapprove: true })}
                                className="h-7 px-2.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200"
                              >
                                重新通过
                              </Button>
                            ) : (
                              <span className="text-[11px] text-slate-400">凭证已失效</span>
                            )}
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openEditApplication(app)}
                              className="h-7 px-2.5 rounded-lg text-xs font-semibold text-slate-700 border-slate-200 hover:bg-slate-100"
                            >
                              <Pencil className="mr-1 h-3 w-3" />
                              编辑
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={7} className="h-64 text-center text-slate-500">
                        <div className="flex flex-col items-center justify-center space-y-1.5">
                          <Code2 className="h-7 w-7 text-slate-300" />
                          <p className="text-sm font-semibold text-slate-700">
                            {applicationStatusFilter === "all"
                              ? "暂无 API 接入申请记录"
                              : applicationStatusFilter === "pending"
                                ? "暂无待审核的 API 接入申请"
                                : applicationStatusFilter === "approved"
                                  ? "暂无已通过的申请记录"
                                  : applicationStatusFilter === "rejected"
                                    ? "暂无已拒绝的申请记录"
                                    : "暂无已移除的申请记录"}
                          </p>
                          <p className="text-xs text-slate-400">
                            当用户在前台「个人中心 - API 接口」提交申请后，所有待审核、已通过、已拒绝和已移除的记录都将完整保留在此处。
                          </p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </AdminTableViewport>
            {renderPaginationBar()}
          </AdminListSurface>
        )}

        {/* 2. API管理 Tab（管理已开通 API 的商户，支持移除 API，移除后需重新申请） */}
        {activeTab === "management" && (
          <AdminListSurface className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <AdminTableViewport>
              <table className="w-full text-left text-xs">
                <thead className={adminListTableHeadClass}>
                  <tr>
                    <th className="px-4 py-3 font-semibold">承接网站 / 邮箱</th>
                    <th className="px-4 py-3 font-semibold">商户 AppID</th>
                    <th className="px-4 py-3 font-semibold">业务场景说明</th>
                    <th className="px-4 py-3 font-semibold">已加白服务器 IP</th>
                    <th className="px-4 py-3 font-semibold">开通时间</th>
                    <th className="px-4 py-3 font-semibold">状态</th>
                    <th className="px-4 py-3 font-semibold text-center">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {pagedMerchants.length > 0 ? (
                    pagedMerchants.map((app) => {
                      const matchedAllWls = whitelists.filter(
                        (w) =>
                          (w.applicationId && w.applicationId === app.id) ||
                          (app.appId && w.appId && w.appId === app.appId) ||
                          (app.email && w.email.toLowerCase() === app.email.toLowerCase())
                      );
                      const activeMerchantWls = matchedAllWls.filter((w) => w.status === "active");
                      const displayIps = Array.from(new Set(activeMerchantWls.map((w) => w.ip)));
                      const allDisabled = matchedAllWls.length > 0 && activeMerchantWls.length === 0;
                      return (
                        <tr key={app.id} className={adminListRowClass}>
                          <td className="px-4 py-3.5">
                            <div className="font-bold text-slate-900">{app.merchantName}</div>
                            <div className="text-[11px] font-mono text-slate-500">{app.email}</div>
                            {app.adminRemark ? (
                              <div
                                title={app.adminRemark}
                                className="mt-1 max-w-[240px] truncate rounded border border-amber-200/80 bg-amber-50 px-1.5 py-0.5 text-[10.5px] text-amber-800"
                              >
                                备注：{app.adminRemark}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex flex-col items-start gap-1">
                              <span className="inline-block rounded bg-orange-50 px-2 py-0.5 text-xs font-mono font-bold text-primary border border-orange-200">
                                {app.appId || "MCH_ACTIVE"}
                              </span>
                              {(() => {
                                const rate = typeof app.discountRate === "number" ? app.discountRate : 1;
                                const catCount = Object.keys(app.categoryDiscounts ?? {}).length;
                                const hasDiscount = rate < 0.9999 || catCount > 0;
                                return (
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span
                                      className={cn(
                                        "inline-flex items-center rounded px-1.5 py-0.5 text-[10.5px] font-semibold border",
                                        hasDiscount
                                          ? "bg-amber-50 text-amber-800 border-amber-200"
                                          : "bg-slate-50 text-slate-500 border-slate-200"
                                      )}
                                    >
                                      供货：{formatRateBadge(rate)}
                                    </span>
                                    {catCount > 0 ? (
                                      <span className="inline-flex items-center rounded bg-indigo-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-indigo-700 border border-indigo-200">
                                        +{catCount}个分类特价
                                      </span>
                                    ) : null}
                                  </div>
                                );
                              })()}
                            </div>
                          </td>
                          <td
                            className="px-4 py-3.5 max-w-[220px] truncate"
                            title={app.businessScenario}
                          >
                            {app.businessScenario}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-slate-800">
                            {displayIps.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {displayIps.map((ip, idx) => (
                                  <span
                                    key={idx}
                                    className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px]"
                                  >
                                    {ip}
                                  </span>
                                ))}
                              </div>
                            ) : allDisabled ? (
                              <span className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 font-sans text-[11px] font-semibold text-rose-700 border border-rose-200">
                                白名单已全停用（拦截）
                              </span>
                            ) : (
                              <span className="font-sans text-slate-400">未绑定（放行全部 IP）</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-slate-500 text-[11px]">
                            {app.reviewedAt || app.appliedAt}
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="h-3 w-3" /> 已开通运行中
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            <div className="inline-flex items-center justify-center gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openEditApplication(app)}
                                className="h-7 px-2.5 rounded-lg text-xs font-semibold text-slate-700 border-slate-200 hover:bg-slate-100"
                              >
                                <Pencil className="mr-1 h-3 w-3" />
                                编辑
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleRevoke(app)}
                                className="h-7 px-2.5 rounded-lg text-xs font-semibold text-rose-600 border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                              >
                                <Trash2 className="mr-1 h-3.5 w-3.5" />
                                移除 API
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={7} className="h-64 text-center text-slate-500">
                        <div className="flex flex-col items-center justify-center space-y-1.5">
                          <UserCheck className="h-7 w-7 text-slate-300" />
                          <p className="text-sm font-semibold text-slate-700">
                            暂无已开通 API 的商户
                          </p>
                          <p className="text-xs text-slate-400">
                            在「API 申请记录」中审核通过的商户将展示在此处，支持随时移除 API 权限（移除后需重新申请）。
                          </p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </AdminTableViewport>
            {renderPaginationBar()}
          </AdminListSurface>
        )}

        {/* 2. IP 加白管理 Tab（flex-1 撑满到底部，与左侧栏完全持平） */}
        {activeTab === "whitelist" && (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
            <AdminListSurface className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <AdminTableViewport>
                <table className="w-full text-left text-xs">
                  <thead className={adminListTableHeadClass}>
                    <tr>
                      <th className="px-4 py-3 font-semibold">白名单 IP 地址</th>
                      <th className="px-4 py-3 font-semibold">归属商户主体</th>
                      <th className="px-4 py-3 font-semibold">商户 AppID</th>
                      <th className="px-4 py-3 font-semibold">服务器说明 / 备注</th>
                      <th className="px-4 py-3 font-semibold">加白生效时间</th>
                      <th className="px-4 py-3 font-semibold">状态</th>
                      <th className="px-4 py-3 font-semibold text-center">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {pagedWhitelists.length > 0 ? (
                      pagedWhitelists.map((wl) => (
                        <tr key={wl.id} className={adminListRowClass}>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-1.5 font-mono font-bold text-slate-900">
                              <Server className="h-3.5 w-3.5 text-emerald-600" />
                              {wl.ip}
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="font-semibold text-slate-800">{wl.merchantName}</div>
                            <div className="text-[11px] font-mono text-slate-400">{wl.email}</div>
                          </td>
                          <td className="px-4 py-3.5 font-mono text-slate-600">{wl.appId}</td>
                          <td className="px-4 py-3.5 text-slate-600">{wl.remark}</td>
                          <td className="px-4 py-3.5 font-mono text-[11px] text-slate-500">
                            {wl.addedAt}
                          </td>
                          <td className="px-4 py-3.5">
                            {wl.status === "disabled" ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 border border-slate-200">
                                <XCircle className="h-3 w-3" /> 已停用
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="h-3 w-3" /> 生效运行中
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            <div className="inline-flex items-center justify-center gap-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openEditWhitelist(wl)}
                                className="h-7 px-2 rounded-lg text-xs font-semibold text-slate-700 border-slate-200 hover:bg-slate-100"
                              >
                                <Pencil className="h-3 w-3 mr-1" />
                                编辑备注
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => handleDeleteWhitelist(wl)}
                                className="h-7 px-2 text-xs font-semibold text-red-600 hover:bg-red-50 hover:text-red-700"
                              >
                                <Trash2 className="h-3.5 w-3.5 mr-1" />
                                移除加白
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={7} className="h-64 text-center text-slate-500">
                          <div className="flex flex-col items-center justify-center space-y-1.5">
                            <ShieldCheck className="h-7 w-7 text-slate-300" />
                            <p className="text-sm font-semibold text-slate-700">
                              暂无已加白的服务器 IP
                            </p>
                            <p className="text-xs text-slate-400">
                              批准商户 API 申请后将自动同步加白 IP，您也可以点击右上角「添加白名单 IP」手动录入。
                            </p>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </AdminTableViewport>
              {renderPaginationBar()}
            </AdminListSurface>
          </div>
        )}

        {/* 3. 分销代理订单 Tab（配备完整的订单金额/成本/净利润计算逻辑，且与左侧栏底部持平） */}
        {activeTab === "orders" && (
          <AdminListSurface className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <AdminTableViewport>
              <table className="w-full text-left text-xs">
                <thead className={adminListTableHeadClass}>
                  <tr>
                    <th className="px-4 py-3 font-semibold">订单编号</th>
                    <th className="px-4 py-3 font-semibold">代理商户 / 客户邮箱</th>
                    <th className="px-4 py-3 font-semibold">商品名称</th>
                    <th className="px-4 py-3 font-semibold">实付金额</th>
                    <th className="px-4 py-3 font-semibold">订单金额/利润</th>
                    <th className="px-4 py-3 font-semibold">履约交付状态</th>
                    <th className="px-4 py-3 font-semibold">下单时间</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {pagedOrders.length > 0 ? (
                    pagedOrders.map((ord) => {
                      const fin = computeOrderFinancials(ord);
                      const isPositiveProfit = fin.profitAmount >= 0;
                      return (
                        <tr key={ord.id} className={adminListRowClass}>
                          <td className="px-4 py-3.5 font-mono font-bold text-slate-900">
                            {ord.orderNo}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="font-semibold text-slate-800">
                              {ord.merchantEmail}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400">
                              {ord.appId}
                            </div>
                          </td>
                          <td
                            className="px-4 py-3.5 max-w-[240px] truncate"
                            title={ord.productName}
                          >
                            {ord.productName}
                          </td>
                          <td className="px-4 py-3.5 font-mono font-bold text-orange-600 tabular-nums">
                            ¥{fin.paidAmount.toFixed(2)}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-600 tabular-nums">
                                <span>总额 ¥{fin.orderAmount.toFixed(2)}</span>
                                <span className="text-slate-300">|</span>
                                <span>成本 ¥{fin.costAmount.toFixed(2)}</span>
                              </div>
                              <div className="flex items-center gap-1">
                                <span
                                  className={cn(
                                    "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums border",
                                    isPositiveProfit
                                      ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                                      : "bg-amber-50 text-amber-700 border-amber-200/80"
                                  )}
                                >
                                  <TrendingUp className="h-3 w-3 shrink-0" />
                                  净利 {isPositiveProfit ? "+" : ""}¥
                                  {fin.profitAmount.toFixed(2)} ({fin.marginPercent}%)
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            {ord.deliveryStatus === "auto_delivered" ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="h-3 w-3" /> 已交付完成
                              </span>
                            ) : ord.deliveryStatus === "failed" ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 border border-rose-200">
                                <XCircle className="h-3 w-3" /> 交付失败
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700 border border-amber-200">
                                <Clock className="h-3 w-3 animate-pulse" /> 履约处理中
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-[11px] text-slate-500">
                            {ord.createdAt}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={7} className="h-64 text-center text-slate-500">
                        <div className="flex flex-col items-center justify-center space-y-1.5">
                          <Store className="h-7 w-7 text-slate-300" />
                          <p className="text-sm font-semibold text-slate-700">
                            {loadingOrders ? "正在同步真实订单数据..." : "暂无分销代理订单记录"}
                          </p>
                          <p className="text-xs text-slate-400">
                            真实订单产生后，系统将自动在此核算每笔订单的实付金额、供货成本与平台净利润。
                          </p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </AdminTableViewport>
            {renderPaginationBar()}
          </AdminListSurface>
        )}
      </div>

      {/* 手动加白对话框 */}
      <Dialog open={addWhitelistOpen} onOpenChange={setAddWhitelistOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              为商户添加服务器 IP 白名单
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddWhitelistSubmit} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">商户登录邮箱</label>
              <Input
                value={addEmail}
                onChange={(e) => setAddEmail(e.target.value)}
                placeholder="例如：merchant@example.com"
                className="h-10 text-xs"
                required
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">商户主体名称</label>
              <Input
                value={addMchName}
                onChange={(e) => setAddMchName(e.target.value)}
                placeholder="例如：企业或开发者主体名称"
                className="h-10 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">
                服务器公网 IP 或 CIDR <span className="text-red-500">*</span>
              </label>
              <Input
                value={addIp}
                onChange={(e) => setAddIp(e.target.value)}
                placeholder="例如：203.0.113.10 或 203.0.113.0/24"
                className="h-10 font-mono text-xs"
                required
              />
              <p className="text-[11px] text-slate-400">
                仅支持已审核通过的商户；IPv4 支持单 IP 或 /8~/32 网段，IPv6 仅支持单 IP 或 /128。
              </p>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">用途或机房备注</label>
              <Input
                value={addRemark}
                onChange={(e) => setAddRemark(e.target.value)}
                placeholder="例如：香港机房自动化采购节点"
                className="h-10 text-xs"
              />
            </div>
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAddWhitelistOpen(false)}
              >
                取消
              </Button>
              <Button
                type="submit"
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                确认加白
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 编辑代理申请 / 商户与内部备注对话框 */}
      <Dialog
        open={Boolean(editingApp)}
        onOpenChange={(open) => {
          if (!open && !savingAppEdit) setEditingApp(null);
        }}
      >
        <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Pencil className="h-4 w-4 text-primary" />
              编辑代理商户、供货折扣与内部备注
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveApplicationEdit} className="space-y-3.5 pt-1">
            {editingApp ? (
              <div className="rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <div>
                  登录邮箱：<span className="font-mono text-slate-800">{editingApp.email}</span>
                </div>
                {editingApp.appId ? (
                  <div className="mt-0.5">
                    商户 AppID：<span className="font-mono font-semibold text-primary">{editingApp.appId}</span>
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">
                承接网站 / 商户名称 <span className="text-red-500">*</span>
              </label>
              <Input
                value={editMerchantName}
                onChange={(e) => setEditMerchantName(e.target.value)}
                maxLength={100}
                placeholder="例如：www.example.com"
                className="h-9 text-xs"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">业务场景说明</label>
              <textarea
                value={editBusinessScenario}
                onChange={(e) => setEditBusinessScenario(e.target.value)}
                maxLength={500}
                rows={2}
                placeholder="例如：商品库存同步、订单履约状态查询"
                className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-primary focus:ring-1 focus:ring-primary/30"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">联系方式</label>
              <Input
                value={editContact}
                onChange={(e) => setEditContact(e.target.value)}
                maxLength={120}
                placeholder="例如：@telegram 或联系邮箱"
                className="h-9 text-xs"
              />
            </div>

            {/* 代理专属供货折扣与分类覆盖配置 */}
            <div className="space-y-2.5 rounded-lg border border-orange-200/80 bg-orange-50/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">专属供货折扣（支持 70% ~ 100%）</span>
                <span className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-primary border border-orange-200">
                  当前预览：{(() => {
                    const p = Number(editDiscountPercent);
                    if (!Number.isFinite(p) || p >= 100) return "原价";
                    return `${Number((p / 10).toFixed(2))}折（省 ${Number((100 - p).toFixed(1))}%）`;
                  })()}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    min={70}
                    max={100}
                    step={0.5}
                    value={editDiscountPercent}
                    onChange={(e) => setEditDiscountPercent(e.target.value)}
                    className="h-8 w-24 bg-white font-mono text-xs"
                  />
                  <span className="text-xs font-semibold text-slate-600">%</span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { label: "原价", pct: "100" },
                    { label: "9.5折", pct: "95" },
                    { label: "9.2折", pct: "92" },
                    { label: "9折", pct: "90" },
                    { label: "8.5折", pct: "85" },
                  ].map((preset) => (
                    <button
                      key={preset.pct}
                      type="button"
                      onClick={() => setEditDiscountPercent(preset.pct)}
                      className={cn(
                        "rounded border px-2 py-1 text-[11px] font-medium transition-colors",
                        editDiscountPercent === preset.pct
                          ? "border-primary bg-primary text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 可选：按分类单独覆盖折扣 */}
              <div className="space-y-2 border-t border-orange-200/70 pt-2">
                <div className="text-[11px] font-semibold text-slate-700">
                  按分类单独覆盖折扣（可选，优先于整站折率；留空即按整站折率）
                </div>
                {editCategoryDiscounts.length > 0 ? (
                  <div className="space-y-1.5">
                    {editCategoryDiscounts.map((item, idx) => (
                      <div
                        key={item.slug}
                        className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate font-medium text-slate-800" title={item.slug}>
                          {categoryLabelMap.get(item.slug) ?? item.slug}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Input
                            type="number"
                            min={70}
                            max={100}
                            step={0.5}
                            value={item.percent}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setEditCategoryDiscounts((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, percent: nextVal } : row))
                              );
                            }}
                            className="h-7 w-20 font-mono text-xs"
                          />
                          <span className="text-[11px] text-slate-500">%</span>
                          <button
                            type="button"
                            onClick={() =>
                              setEditCategoryDiscounts((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="rounded px-1.5 py-0.5 text-[11px] text-rose-600 hover:bg-rose-50"
                          >
                            删除
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="flex items-center gap-1.5">
                  <select
                    value={newOverrideSlug}
                    onChange={(e) => setNewOverrideSlug(e.target.value)}
                    className="h-8 flex-1 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700 outline-none focus:border-primary"
                  >
                    <option value="">选择要单独设折的分类...</option>
                    {discountCategories
                      .filter((c) => !editCategoryDiscounts.some((x) => x.slug === c.slug))
                      .map((c) => (
                        <option key={c.slug} value={c.slug}>
                          {c.parentName ? `${c.parentName} · ${c.name}` : c.name}
                        </option>
                      ))}
                  </select>
                  <Input
                    type="number"
                    min={70}
                    max={100}
                    step={0.5}
                    value={newOverridePercent}
                    onChange={(e) => setNewOverridePercent(e.target.value)}
                    className="h-8 w-20 bg-white font-mono text-xs"
                    placeholder="92"
                  />
                  <span className="text-[11px] text-slate-500">%</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddCategoryOverride}
                    className="h-8 px-2.5 text-xs"
                  >
                    <Plus className="mr-0.5 h-3 w-3" />
                    添加
                  </Button>
                </div>
              </div>

              {!discountSupported ? (
                <p className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] text-rose-800">
                  当前数据库尚未添加 discount_rate / category_discounts 列，请先执行最新迁移脚本后再保存非原价折扣。
                </p>
              ) : (
                <p className="text-[11px] text-emerald-800">
                  强制成本保护已启用：任何商品折后价永不低于 进货成本 × 1.10（保底 ≥10% 毛利）；未配置进货成本的商品自动按原价结算；AI 分类商品不开放分销。
                </p>
              )}
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  管理员内部备注（仅后台可见）
                </label>
                <span className="text-[11px] font-mono text-slate-400">
                  {editAdminRemark.length}/500
                </span>
              </div>
              <textarea
                value={editAdminRemark}
                onChange={(e) => setEditAdminRemark(e.target.value)}
                maxLength={500}
                rows={3}
                placeholder="例如：TG 群老客户、推荐来源、临时测试对接说明..."
                className="w-full rounded-md border border-amber-200 bg-amber-50/40 px-3 py-2 text-xs text-slate-800 outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-300/40"
              />
              {!adminRemarkSupported ? (
                <p className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                  当前数据库尚未添加 admin_remark 列，如需保存内部备注请先在 Supabase SQL Editor 执行最新迁移脚本。
                </p>
              ) : (
                <p className="text-[11px] text-slate-400">
                  仅后台超级管理员内部可见，不会返回给客户或商户 API；每次修改均记入操作审计日志。
                </p>
              )}
            </div>
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={savingAppEdit}
                onClick={() => setEditingApp(null)}
              >
                取消
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={savingAppEdit}
                className="bg-slate-900 hover:bg-slate-800 text-white font-bold"
              >
                {savingAppEdit ? "保存中..." : "保存修改"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 编辑白名单 IP 备注对话框 */}
      <Dialog
        open={Boolean(editingWl)}
        onOpenChange={(open) => {
          if (!open && !savingWlEdit) setEditingWl(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Pencil className="h-4 w-4 text-emerald-600" />
              编辑白名单 IP 备注
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveWhitelistEdit} className="space-y-3.5 pt-1">
            {editingWl ? (
              <div className="rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 space-y-0.5">
                <div>
                  白名单 IP：<span className="font-mono font-bold text-slate-900">{editingWl.ip}</span>
                </div>
                <div>
                  归属商户：{editingWl.merchantName}（<span className="font-mono">{editingWl.appId}</span>）
                </div>
              </div>
            ) : null}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">服务器说明 / 备注</label>
                <span className="text-[11px] font-mono text-slate-400">
                  {editWlRemark.length}/200
                </span>
              </div>
              <Input
                value={editWlRemark}
                onChange={(e) => setEditWlRemark(e.target.value)}
                maxLength={200}
                placeholder="例如：香港机房主出口、重写对接临时节点"
                className="h-9 text-xs"
              />
            </div>
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={savingWlEdit}
                onClick={() => setEditingWl(null)}
              >
                取消
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={savingWlEdit}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                {savingWlEdit ? "保存中..." : "保存备注"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </AdminPageShell>
  );
}
