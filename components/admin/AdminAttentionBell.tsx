"use client";

import Link from "next/link";
import { Bell } from "lucide-react";
import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import glass from "./v2/AdminPremiumGlass.module.css";

const queues = [
  ["payments", "支付与充值异常", "/admin/payments?view=exceptions"],
  ["low", "低库存商品（1–5）", "/admin/products?stockLevel=low_stock"],
  ["empty", "零库存商品", "/admin/products?stockLevel=zero_stock"],
  ["refunds", "待处理及进行中退款", "/admin/refunds"],
  ["tickets", "处理中工单与咨询", "/admin/tickets?tab=processing"],
] as const;

type Snapshot = Partial<Record<typeof queues[number][0], number | null>> & { checkedAt: string };

export function AdminAttentionBell() {
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => controller.abort(), 15000);
    fetch("/api/admin/notifications/attention", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const result: Snapshot = await response.json();
        if (!Number.isFinite(Date.parse(result.checkedAt))) throw new Error();
        if (active) setSnapshot(result);
      })
      .catch(() => { if (active) setFailed(true); })
      .finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [open, version]);

  function refresh() {
    setSnapshot(null);
    setFailed(false);
    setVersion((n) => n + 1);
  }

  return (
    <Sheet open={open} onOpenChange={(next) => { if (next) refresh(); setOpen(next); }}>
      <SheetTrigger asChild>
        <button type="button" aria-label="查看运营提醒" className="flex h-9 w-9 items-center justify-center rounded-xl transition-colors duration-200 hover:bg-[#edf2fd]/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-v2-primary)]">
          <Bell className="h-4 w-4" aria-hidden="true" />
        </button>
      </SheetTrigger>
      <SheetContent side="right" className={cn(glass.detailDrawer, "w-full sm:max-w-sm")}>
        <SheetTitle>运营提醒</SheetTitle>
        <p className="mt-2 text-xs text-slate-500" role="status">
          {failed ? "读取失败，请重试" : snapshot ? "查询时间 " + new Date(snapshot.checkedAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" }) + "（北京时间）" : "正在读取待办…"}
        </p>
        <nav aria-label="运营待办" className="my-5 divide-y">
          {snapshot && queues.map(([key, label, href]) => {
            if (key === "refunds" && !(key in snapshot)) return null;
            const count = snapshot[key];
            return (
              <Link key={key} href={href} prefetch={false} onClick={() => setOpen(false)}
                className="flex items-center justify-between gap-2 py-4 text-sm hover:underline">
                {label}
                <span className={count ? "font-semibold text-amber-700" : "text-slate-500"}>
                  {typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : "暂不可用"}
                </span>
              </Link>
            );
          })}
        </nav>
        <button type="button" disabled={!snapshot && !failed} onClick={refresh} className="rounded-md border px-4 py-2 text-sm disabled:opacity-50">刷新提醒</button>
      </SheetContent>
    </Sheet>
  );
}
