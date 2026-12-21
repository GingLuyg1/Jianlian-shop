import { Suspense } from "react";
import type { Metadata } from "next";

import AdminSecurityClient from "@/components/admin/security/AdminSecurityClient";

export const metadata: Metadata = {
  title: "管理员安全与 2FA",
};

export const dynamic = "force-dynamic";

export default function AdminSecurityPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[260px] items-center justify-center text-sm text-slate-500">
          正在加载安全设置...
        </div>
      }
    >
      <AdminSecurityClient />
    </Suspense>
  );
}
