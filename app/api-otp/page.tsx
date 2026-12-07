"use client";

import { Suspense, useEffect } from "react";
import PublicLayout from "@/components/layout/PublicLayout";
import { publicMainPanelHeightClassName } from "@/components/layout/public-content";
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
      mobileNavigationUntilLg
      contentClassName={cn("max-w-none px-4 py-3 md:px-6", isMobile && "!px-2")}
    >
      <div
        data-testid="api-otp-page"
        className={cn(
          "mx-auto flex w-full max-w-[1540px] flex-col overflow-visible md:min-h-0 md:overflow-hidden",
          publicMainPanelHeightClassName,
          isMobile && "!h-auto !min-h-0 !overflow-visible"
        )}
      >
        <Suspense
          fallback={
            <div className="flex flex-1 items-center justify-center rounded-2xl border border-white/80 bg-white/65 p-8 text-center text-sm text-slate-500 backdrop-blur-xl">
              正在加载 API 邮箱接码专区...
            </div>
          }
        >
          <ApiOtpWorkspaceClient />
        </Suspense>
      </div>
    </PublicLayout>
  );
}

export default function ApiOtpPage() {
  return <ApiOtpPageInner />;
}
