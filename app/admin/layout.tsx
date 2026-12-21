import { ReactNode } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import AdminLayout from "@/components/admin/AdminLayout";
import {
  evaluateAdminMfaGate,
  isAdmin2FARequired,
  normalizePolicyPathname,
} from "@/lib/auth/admin-security-policy.mjs";
import { getAdminMfaAssuranceLevel, getServerAdminContext } from "@/lib/auth/require-admin";

export const metadata: Metadata = {
  title: "后台管理",
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default async function Layout({ children }: { children: ReactNode }) {
  const admin = await getServerAdminContext({ mfaMode: "skip_mfa" });

  if (!admin.ok) {
    if (admin.status === 404) {
      notFound();
    }
    if (admin.status === 401) {
      redirect("/login?redirect=/admin");
    }

    return <AdminAccessDenied message={admin.message} />;
  }

  let pathname = "";
  try {
    const hdrs = await headers();
    pathname = hdrs.get("x-admin-pathname") ?? "";
  } catch {
    pathname = "";
  }

  const normalizedPathname = normalizePolicyPathname(pathname) || "/admin";
  const require2fa = isAdmin2FARequired(process.env);
  let mfaLockedShell = normalizedPathname === "/admin/mfa-verify";

  if (require2fa) {
    const aal = await getAdminMfaAssuranceLevel(admin.supabase, admin.user);
    const gate = evaluateAdminMfaGate({
      require2fa: true,
      currentLevel: aal.error ? null : aal.currentLevel,
      nextLevel: aal.error ? null : aal.nextLevel,
      pathname: normalizedPathname,
      kind: "page",
    });

    if (!gate.allowed && gate.redirectTo) {
      redirect(gate.redirectTo);
    }

    if (aal.currentLevel !== "aal2") {
      mfaLockedShell = true;
    }
  }

  if (mfaLockedShell) {
    return (
      <div className="min-h-screen bg-slate-100 text-slate-900">
        {children}
      </div>
    );
  }

  return <AdminLayout guard={false}>{children}</AdminLayout>;
}

function AdminAccessDenied({ message }: { message: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200">
        <p className="text-sm font-medium text-red-600">无后台访问权限</p>
        <h1 className="mt-3 text-xl font-bold text-slate-950">无法进入管理后台</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">
          {message || "当前账号没有管理员权限。"}
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-slate-950 px-4 text-sm font-medium text-white hover:bg-slate-800"
        >
          返回首页
        </Link>
      </div>
    </div>
  );
}
