"use client";

import { type ReactNode } from "react";

import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { cn } from "@/lib/utils";
import { mallShellClassName } from "./product-ui";

export default function CategoryContentBoundary({
  children,
  hideSecondaryRail = false,
}: {
  children: ReactNode;
  hideSecondaryRail?: boolean;
}) {
  const { isMobile } = useMobileStorefront();
  return (
    <div
      data-testid="storefront-category-layout"
      data-single-column={hideSecondaryRail ? "true" : undefined}
      className={cn(
        mallShellClassName,
        hideSecondaryRail && "lg:!grid-cols-1",
        isMobile &&
          (hideSecondaryRail
            ? "!grid-cols-1 !items-stretch !h-full !max-h-full !flex-1 !min-h-0 !overflow-hidden"
            : "!grid-cols-[clamp(82px,20.5vw,112px)_minmax(0,1fr)] !items-stretch !h-full !max-h-full !flex-1 !min-h-0 !overflow-hidden !gap-1.5")
      )}
    >
      {children}
    </div>
  );
}
