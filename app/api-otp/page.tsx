"use client";

import { Suspense, useEffect } from "react";
import PublicLayout from "@/components/layout/PublicLayout";
import { StorefrontScrollFadePanel } from "@/components/layout/StorefrontScrollFadePanel";
import ApiOtpWorkspaceClient from "@/components/api-otp/ApiOtpWorkspaceClient";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { setRouteDocumentTitle } from "@/lib/navigation/document-title";
import { cn } from "@/lib/utils";

function ApiOtpPageInner() {
  const { isMobile } = useMobileStorefront();

  useEffect(() => {
    setRouteDocumentTitle("API 接码 | Jianlian Shop");
  }, []);

  return (
    <PublicLayout
      viewportLocked
      mobileNavigationUntilLg
      contentClassName={cn("p-0 max-w-none flex flex-col min-h-0", isMobile && "!px-3 !py-2.5")}
    >
      <StorefrontScrollFadePanel
        testId="api-otp-page"
        innerClassName="max-w-[1540px] lg:w-[calc(100%-50px)] lg:max-w-[1490px]"
      >
        <Suspense
          fallback={
            <div className="rounded-2xl border border-white/80 bg-white/65 p-8 text-center text-sm text-slate-500 backdrop-blur-xl">
              正在加载 API 邮箱接码专区...
            </div>
          }
        >
          <ApiOtpWorkspaceClient />
        </Suspense>
      </StorefrontScrollFadePanel>
    </PublicLayout>
  );
}

export default function ApiOtpPage() {
  return <ApiOtpPageInner />;
}
