"use client";

import { Suspense, useEffect } from "react";
import PublicLayout from "@/components/layout/PublicLayout";
import { publicMainPanelHeightClassName } from "@/components/layout/public-content";
import TempPhoneWorkspaceClient from "@/components/temp-phone/TempPhoneWorkspaceClient";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { setRouteDocumentTitle } from "@/lib/navigation/document-title";
import { cn } from "@/lib/utils";

function TempPhonePageInner() {
  const { isMobile } = useMobileStorefront();

  useEffect(() => {
    setRouteDocumentTitle("全球接码 | Jianlian Shop");
  }, []);

  return (
    <PublicLayout
      mobileNavigationUntilLg
      mobileFooterBottomInset
      contentClassName={cn("max-w-none px-4 py-3 md:px-6", isMobile && "!px-2")}
    >
      <div
        data-testid="temp-phone-page"
        className={cn(
          "mx-auto flex w-full max-w-[1540px] flex-col overflow-visible md:min-h-0 md:overflow-hidden",
          !isMobile && "lg:w-[calc(100%-50px)] lg:max-w-[1490px]",
          publicMainPanelHeightClassName,
          isMobile && "!h-auto !min-h-0 !overflow-visible"
        )}
      >
        <Suspense fallback={<div className="p-6 text-center text-sm text-slate-500">正在加载全球接码工作台...</div>}>
          <TempPhoneWorkspaceClient />
        </Suspense>
      </div>
    </PublicLayout>
  );
}

export default function TempPhonePage() {
  return <TempPhonePageInner />;
}
