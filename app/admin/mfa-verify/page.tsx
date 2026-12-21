import { Suspense } from "react";
import type { Metadata } from "next";

import AdminMfaVerifyClient from "@/components/admin/security/AdminMfaVerifyClient";

export const metadata: Metadata = {
  title: "管理员两步验证（2FA）",
};

export const dynamic = "force-dynamic";

export default function AdminMfaVerifyPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
          正在加载安全验证...
        </div>
      }
    >
      <AdminMfaVerifyClient />
    </Suspense>
  );
}
