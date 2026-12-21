import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  ClipboardList,
  LayoutDashboard,
  Package,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import {
  getNavigationGroupForPath,
  isAdminPathActive,
} from "./admin-navigation-state.mjs";

export type AdminNavigationGroupKey = "trade" | "products" | "users" | "operations" | "system";

type AdminNavigationLink = {
  type: "link";
  label: string;
  href: string;
  icon: LucideIcon;
};

export type AdminNavigationGroup = {
  type: "group";
  key: AdminNavigationGroupKey;
  label: string;
  icon: LucideIcon;
  routePrefixes?: readonly string[];
  children: readonly {
    label: string;
    href: string;
  }[];
};

export type AdminNavigationItem = AdminNavigationLink | AdminNavigationGroup;

export const adminNavigationItems: readonly AdminNavigationItem[] = [
  { type: "link", label: "控制台", href: "/admin", icon: LayoutDashboard },
  {
    type: "group",
    key: "trade",
    label: "交易中心",
    icon: ClipboardList,
    routePrefixes: [
      "/admin/lookup",
      "/admin/orders",
      "/admin/payments",
      "/admin/recharges",
      "/admin/refunds",
      "/admin/balance-ledger",
      "/admin/coupons",
    ],
    children: [
      { label: "查单工作台", href: "/admin/lookup" },
      { label: "订单管理", href: "/admin/orders" },
      { label: "支付流水", href: "/admin/payments" },
      { label: "充值管理", href: "/admin/recharges" },
      { label: "售后退款", href: "/admin/refunds" },
      { label: "余额流水", href: "/admin/balance-ledger" },
      { label: "优惠券管理", href: "/admin/coupons" },
    ],
  },
  {
    type: "group",
    key: "products",
    label: "商品与货源",
    icon: Package,
    routePrefixes: [
      "/admin/products",
      "/admin/categories",
      "/admin/inventory",
      "/admin/suppliers",
      "/admin/supplier-fulfillment",
      "/admin/media",
    ],
    children: [
      { label: "商品列表", href: "/admin/products" },
      { label: "分类管理", href: "/admin/categories" },
      { label: "数字库存", href: "/admin/inventory" },
      { label: "供应商管理", href: "/admin/suppliers" },
      { label: "供应商采购订单", href: "/admin/supplier-fulfillment" },
      { label: "媒体资源", href: "/admin/media" },
    ],
  },
  {
    type: "group",
    key: "users",
    label: "用户与客服",
    icon: Users,
    routePrefixes: ["/admin/users", "/admin/privacy-requests", "/admin/tickets", "/admin/agents", "/admin/risk"],
    children: [
      { label: "用户管理", href: "/admin/users" },
      { label: "工单处理", href: "/admin/tickets" },
      { label: "代理与分销", href: "/admin/agents" },
      { label: "风险审核", href: "/admin/risk" },
    ],
  },
  {
    type: "group",
    key: "operations",
    label: "运营设置",
    icon: SlidersHorizontal,
    routePrefixes: ["/admin/behavior", "/admin/settings", "/admin/notifications", "/admin/finance", "/admin/reports"],
    children: [
      { label: "站点设置", href: "/admin/settings" },
      { label: "邮件通知", href: "/admin/notifications/email-deliveries" },
      { label: "用户行为分析", href: "/admin/behavior" },
      { label: "财务与报表", href: "/admin/finance" },
    ],
  },
  {
    type: "group",
    key: "system",
    label: "系统运维",
    icon: AlertTriangle,
    routePrefixes: ["/admin/system", "/admin/system-errors", "/admin/audit-logs", "/admin/security"],
    children: [
      { label: "生产看板", href: "/admin/system" },
      { label: "定时任务状态", href: "/admin/system/workers" },
      { label: "异常中心", href: "/admin/system-errors" },
      { label: "请求追踪", href: "/admin/system/request-traces" },
      { label: "数据一致性巡检", href: "/admin/system/data-consistency" },
      { label: "事务补偿", href: "/admin/system/compensations" },
      { label: "数据库状态", href: "/admin/system/database" },
      { label: "操作日志", href: "/admin/audit-logs" },
      { label: "安全与 2FA", href: "/admin/security" },
    ],
  },
];

export function isAdminNavigationGroup(item: AdminNavigationItem): item is AdminNavigationGroup {
  return item.type === "group";
}

export function isAdminNavigationLinkActive(
  pathname: string,
  href: string,
  productView: string | null,
  agentTab?: string | null
) {
  if (href === "/admin/categories") {
    return isPathActive(pathname, href) || (isPathActive(pathname, "/admin/products") && productView === "categories");
  }
  if (href === "/admin/products") {
    return isPathActive(pathname, href) && productView !== "categories";
  }
  if (href === "/admin/finance") {
    return isPathActive(pathname, "/admin/finance") || isPathActive(pathname, "/admin/reports");
  }
  if (href === "/admin/users") {
    return isPathActive(pathname, "/admin/users") || isPathActive(pathname, "/admin/privacy-requests");
  }
  if (href === "/admin/privacy-requests") {
    return isPathActive(pathname, "/admin/privacy-requests");
  }
  if (href === "/admin/system") {
    return pathname === "/admin/system";
  }
  if (href === "/admin/agents") {
    void agentTab;
    return isPathActive(pathname, "/admin/agents");
  }
  return isPathActive(pathname, href);
}

export function isAdminNavigationGroupActive(pathname: string, item: AdminNavigationGroup) {
  return getAdminNavigationGroup(pathname) === item.key;
}

export function getAdminNavigationGroup(pathname: string): AdminNavigationGroupKey | null {
  return getNavigationGroupForPath(
    pathname,
    adminNavigationItems.filter(isAdminNavigationGroup)
  ) as AdminNavigationGroupKey | null;
}

const isPathActive = isAdminPathActive;
