"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  History,
  Mail,
  Package,
  Search,
  Sparkles,
  Tag,
  User,
} from "lucide-react";
import AdminStatusBadge, { type AdminStatusTone } from "@/components/admin/v2/AdminStatusBadge";
import {
  TICKET_PRIORITIES,
  TICKET_TYPES,
  type TicketItem,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/tickets/types";
import { cn } from "@/lib/utils";

export function getTicketStatusTone(status: TicketStatus): AdminStatusTone {
  return status === "completed" ? "success" : "warning";
}

export function getTicketStatusLabel(status: TicketStatus): string {
  return status === "completed" ? "已处理" : "待处理";
}

export function getTicketPriorityTone(priority: TicketPriority): AdminStatusTone {
  if (priority === "emergency") return "danger";
  if (priority === "urgent") return "warning";
  return "neutral";
}

export type QuickReplyTemplate = {
  id: string;
  category: string;
  title: string;
  content: string;
};

export const ADMIN_TICKET_QUICK_REPLIES: readonly QuickReplyTemplate[] = [
  {
    id: "ack-checking",
    category: "通用",
    title: "已收到正在核查",
    content: "您好，我们已收到您的反馈，正在为您核查订单与发货记录，核实完成后会第一时间在此为您同步处理结果，请稍候。",
  },
  {
    id: "delivered-guide",
    category: "发货",
    title: "指引查看订单交付内容",
    content: "您好，该订单已完成发货。请前往官网「订单查询」页面输入订单号或下单邮箱查看完整交付内容与使用说明；如仍无法查看请回复截图，我们立即协助处理。",
  },
  {
    id: "recharge-check",
    category: "支付",
    title: "支付 / 充值核验信息收集",
    content: "您好，为加速帮您核实到账情况，请提供：1）平台订单号或充值单号；2）付款金额与支付方式（支付宝/微信/USDT）；3）付款凭证截图或链上交易哈希（TxHash）。",
  },
  {
    id: "refund-balance",
    category: "售后",
    title: "原路/余额退款说明",
    content: "您好，经核实该笔订单符合售后退款条件，款项已按对应规则为您发起处理，请留意账户余额或原支付渠道到账通知。如有其他问题欢迎随时留言。",
  },
  {
    id: "api-access",
    category: "开放平台",
    title: "开放平台 API 接入指引",
    content: "您好，请先前往官网「个人中心 → API 控制台（/account/api）」提交商户接入申请，审核通过后将签发 AppID / AppSecret；如需加白固定出口 IP 或评估定制协议，请在此提供您的 AppID 与出口 IP。",
  },
  {
    id: "resolved-close",
    category: "结单",
    title: "问题已处理 · 欢迎随时追问",
    content: "您好，您反馈的问题已处理完成。本工单先为您更新为「已处理」，如后续使用中还有任何疑问，直接在此回复即可自动重新打开对话。",
  },
];

interface TicketCustomerContextPanelProps {
  currentTicket: TicketItem;
  sources: TicketItem[];
  allTickets: TicketItem[];
  onCopy: (value: string, label: string) => void;
  onSelectTicket: (ticket: TicketItem) => void;
  onInsertQuickReply: (content: string) => void;
  className?: string;
}

export default function TicketCustomerContextPanel({
  currentTicket,
  sources,
  allTickets,
  onCopy,
  onSelectTicket,
  onInsertQuickReply,
  className,
}: TicketCustomerContextPanelProps) {
  const [templateQuery, setTemplateQuery] = useState("");

  const normalizedEmail = (currentTicket.email || "").trim().toLowerCase();

  const customerTickets = useMemo(() => {
    if (!normalizedEmail) return sources;
    const matched = allTickets.filter(
      (item) => (item.email || "").trim().toLowerCase() === normalizedEmail
    );
    return matched.length ? matched : sources;
  }, [allTickets, normalizedEmail, sources]);

  const historySummary = useMemo(() => {
    const processing = customerTickets.filter((t) => t.status === "processing").length;
    const completed = customerTickets.filter((t) => t.status === "completed").length;
    const flagged = customerTickets.filter((t) => t.isFlagged).length;
    return { total: customerTickets.length, processing, completed, flagged };
  }, [customerTickets]);

  const relatedOrderNos = useMemo(() => {
    const set = new Set<string>();
    if (currentTicket.orderNo?.trim()) set.add(currentTicket.orderNo.trim());
    for (const item of customerTickets) {
      if (item.orderNo?.trim()) set.add(item.orderNo.trim());
    }
    return Array.from(set);
  }, [currentTicket.orderNo, customerTickets]);

  const filteredTemplates = useMemo(() => {
    const q = templateQuery.trim().toLowerCase();
    if (!q) return ADMIN_TICKET_QUICK_REPLIES;
    return ADMIN_TICKET_QUICK_REPLIES.filter(
      (tpl) =>
        tpl.title.toLowerCase().includes(q) ||
        tpl.category.toLowerCase().includes(q) ||
        tpl.content.toLowerCase().includes(q)
    );
  }, [templateQuery]);

  const typeObj = TICKET_TYPES.find((item) => item.value === currentTicket.type);
  const priorityObj = TICKET_PRIORITIES.find((item) => item.value === currentTicket.priority);
  const emailOrdersHref = currentTicket.email
    ? `/admin/orders?search=${encodeURIComponent(currentTicket.email)}`
    : "/admin/orders";

  return (
    <aside
      data-testid="ticket-customer-context-panel"
      className={cn(
        "flex h-full min-h-0 flex-col overflow-y-auto border-l border-slate-200/80 bg-slate-50/55 p-3.5 space-y-3.5 text-xs",
        className
      )}
    >
      {/* 1. 客户资料与工单元数据 */}
      <section className="rounded-2xl border border-white/95 bg-white/90 p-3.5 shadow-[0_8px_22px_-18px_rgba(15,23,42,0.28)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
              <User className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900">客户信息</div>
              <div className="text-[11px] text-slate-500">
                {currentTicket.channel === "live_chat" ? "在线客服会话" : "提交工单"}
              </div>
            </div>
          </div>
          <AdminStatusBadge tone={getTicketStatusTone(currentTicket.status)} size="compact">
            {getTicketStatusLabel(currentTicket.status)}
          </AdminStatusBadge>
        </div>

        <div className="space-y-2 border-t border-slate-100 pt-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 shrink-0">
              <Mail className="h-3 w-3" />
              客户邮箱
            </span>
            <div className="flex items-center gap-1 min-w-0">
              <span className="truncate font-mono text-[11px] font-semibold text-slate-800" title={currentTicket.email}>
                {currentTicket.email || "未留邮箱"}
              </span>
              {currentTicket.email ? (
                <button
                  type="button"
                  onClick={() => onCopy(currentTicket.email, "客户邮箱")}
                  className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  title="复制客户邮箱"
                >
                  <Copy className="h-3 w-3" />
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              <Tag className="h-3 w-3" />
              工单分类
            </span>
            <span className="font-medium text-slate-800">{typeObj?.label || currentTicket.type}</span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">优先级</span>
            <AdminStatusBadge tone={getTicketPriorityTone(currentTicket.priority)} size="compact">
              {priorityObj?.label || currentTicket.priority}
            </AdminStatusBadge>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">创建时间</span>
            <span className="font-mono text-[11px] text-slate-600">{currentTicket.createdAt}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">最近更新</span>
            <span className="font-mono text-[11px] text-slate-600">{currentTicket.updatedAt}</span>
          </div>
        </div>
      </section>

      {/* 2. 关联订单快速跳转 */}
      <section className="rounded-2xl border border-white/95 bg-white/90 p-3.5 shadow-[0_8px_22px_-18px_rgba(15,23,42,0.28)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            <Package className="h-3.5 w-3.5 text-orange-600" />
            关联订单快捷入口
          </span>
          <span className="text-[11px] tabular-nums text-slate-400">{relatedOrderNos.length} 笔</span>
        </div>

        {relatedOrderNos.length > 0 ? (
          <div className="space-y-1.5">
            {relatedOrderNos.map((orderNo) => (
              <div
                key={orderNo}
                className="flex items-center justify-between gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/75 px-2.5 py-1.5"
              >
                <span className="truncate font-mono text-[11px] font-semibold text-slate-800" title={orderNo}>
                  {orderNo}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onCopy(orderNo, "订单号")}
                    className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                    title="复制订单号"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  <Link
                    href={`/admin/orders?search=${encodeURIComponent(orderNo)}`}
                    className="inline-flex items-center gap-0.5 rounded-lg bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 ring-1 ring-inset ring-blue-200/80 hover:bg-blue-100"
                  >
                    <span>查订单</span>
                    <ExternalLink className="h-2.5 w-2.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-slate-500">该工单未填写具体订单号，可直接按客户邮箱检索历史订单。</p>
        )}

        <Link
          href={emailOrdersHref}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/60 hover:text-blue-700"
        >
          <span>按客户邮箱查看全部订单</span>
          <ExternalLink className="h-3 w-3" />
        </Link>
      </section>

      {/* 3. 历史工单统计与快速切换 */}
      <section className="rounded-2xl border border-white/95 bg-white/90 p-3.5 shadow-[0_8px_22px_-18px_rgba(15,23,42,0.28)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            <History className="h-3.5 w-3.5 text-slate-600" />
            历史工单概况
          </span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-700">
            共 {historySummary.total} 条
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div className="rounded-xl bg-amber-50/75 px-2 py-1.5 ring-1 ring-inset ring-amber-200/70">
            <div className="flex items-center justify-center gap-1 text-[10px] text-amber-700">
              <Clock className="h-2.5 w-2.5" />
              待处理
            </div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-amber-900">
              {historySummary.processing}
            </div>
          </div>
          <div className="rounded-xl bg-emerald-50/75 px-2 py-1.5 ring-1 ring-inset ring-emerald-200/70">
            <div className="flex items-center justify-center gap-1 text-[10px] text-emerald-700">
              <CheckCircle2 className="h-2.5 w-2.5" />
              已处理
            </div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-emerald-900">
              {historySummary.completed}
            </div>
          </div>
          <div className="rounded-xl bg-slate-100/80 px-2 py-1.5 ring-1 ring-inset ring-slate-200/70">
            <div className="flex items-center justify-center gap-1 text-[10px] text-slate-600">
              <Bookmark className="h-2.5 w-2.5" />
              已标记
            </div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-800">
              {historySummary.flagged}
            </div>
          </div>
        </div>

        {customerTickets.length > 1 ? (
          <div className="max-h-36 space-y-1 overflow-y-auto pt-1">
            {customerTickets.slice(0, 8).map((item) => {
              const active = item.id === currentTicket.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTicket(item)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left transition-colors cursor-pointer",
                    active
                      ? "border-blue-200 bg-blue-50/75 text-blue-900"
                      : "border-transparent bg-slate-50/70 text-slate-700 hover:border-slate-200 hover:bg-white"
                  )}
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono text-[10px] font-semibold">{item.id}</div>
                    <div className="truncate text-[11px] text-slate-600">{item.title}</div>
                  </div>
                  <AdminStatusBadge tone={getTicketStatusTone(item.status)} size="compact">
                    {getTicketStatusLabel(item.status)}
                  </AdminStatusBadge>
                </button>
              );
            })}
          </div>
        ) : null}
      </section>

      {/* 4. 一键插入常用快捷回复模板 */}
      <section className="rounded-2xl border border-white/95 bg-white/90 p-3.5 shadow-[0_8px_22px_-18px_rgba(15,23,42,0.28)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            <Sparkles className="h-3.5 w-3.5 text-blue-600" />
            快捷回复模板
          </span>
          <span className="text-[10px] text-slate-400">点击一键插入</span>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={templateQuery}
            onChange={(e) => setTemplateQuery(e.target.value)}
            placeholder="筛选话术模板…"
            className="h-8 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-7 pr-2.5 text-[11px] text-slate-800 outline-none transition focus:border-blue-400 focus:bg-white"
          />
        </div>

        <div className="space-y-1.5">
          {filteredTemplates.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onInsertQuickReply(tpl.content)}
              className="group w-full rounded-xl border border-slate-200/80 bg-slate-50/55 p-2.5 text-left transition-all hover:border-blue-300 hover:bg-blue-50/50 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-800 group-hover:text-blue-700">
                  {tpl.title}
                </span>
                <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-inset ring-slate-200/80">
                  {tpl.category}
                </span>
              </div>
              <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-slate-500">
                {tpl.content}
              </p>
            </button>
          ))}
          {filteredTemplates.length === 0 ? (
            <p className="py-3 text-center text-[11px] text-slate-400">未找到匹配的快捷回复</p>
          ) : null}
        </div>
      </section>
    </aside>
  );
}
