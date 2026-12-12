import { Suspense } from "react";
import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminLookupWorkspace from "@/components/admin/lookup/AdminLookupWorkspace";

export const dynamic = "force-dynamic";

export default function AdminLookupPage() {
  return (
    <AdminPageShell
      title="查单工作台"
      description="一框聚合订单、充值、支付会话、回调、对账、退款与买家档案，支持就地安全处置"
    >
      <Suspense fallback={<div className="py-12 text-center text-xs text-slate-400">正在加载查单工作台...</div>}>
        <AdminLookupWorkspace />
      </Suspense>
    </AdminPageShell>
  );
}
