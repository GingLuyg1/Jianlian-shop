import { Suspense } from "react";
import { headers } from "next/headers";
import AuthScreen from "@/components/auth/AuthScreen";
import { isAdminHostConfigured, isAdminHostRequest } from "@/lib/auth/admin-security-policy.mjs";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  let isAdminHost = false;
  if (isAdminHostConfigured(process.env)) {
    try {
      const hdrs = await headers();
      isAdminHost = isAdminHostRequest(hdrs.get("host"), process.env);
    } catch {
      isAdminHost = false;
    }
  }

  return (
    <Suspense fallback={<div role="status" className="px-5 py-8 text-center text-sm text-muted-foreground">登录页面加载中...</div>}>
      <AuthScreen mode="login" isAdminHost={isAdminHost} />
    </Suspense>
  );
}
