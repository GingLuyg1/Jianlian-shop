"use client";

import { type ReactNode, useEffect } from "react";
import { usePathname } from "next/navigation";

import { AuthProfileProvider } from "@/components/auth/AuthProfileProvider";
import { SettingsProvider } from "@/components/settings/SettingsProvider";
import { installStorefrontPerfTierGuard } from "@/lib/motion/perf-tier";
import { clearStorefrontPageExit } from "@/lib/motion/storefront-page-transition";
import StorefrontCeramicReliefBg from "./StorefrontCeramicReliefBg";

/**
 * Root-level persistent storefront providers and background canvas.
 * Mounting StorefrontCeramicReliefBg here keeps the backdrop alive across every
 * storefront route change (eliminating white flash & GPU blur re-rasterization).
 */
export default function StorefrontGlobalProviders({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();
  const isAdminRoute = Boolean(pathname && pathname.startsWith("/admin"));
  const isAuthFullScreenRoute = Boolean(
    pathname &&
      /^\/(?:en\/)?(?:login|register|forgot-password|reset-password)(?:\/|$)/.test(pathname)
  );

  useEffect(() => {
    if (isAdminRoute) {
      delete document.documentElement.dataset.storefrontActive;
    } else {
      document.documentElement.dataset.storefrontActive = "true";
    }
  }, [isAdminRoute]);

  useEffect(() => {
    clearStorefrontPageExit();
  }, [pathname]);

  useEffect(() => {
    return installStorefrontPerfTierGuard();
  }, []);

  return (
    <SettingsProvider>
      <AuthProfileProvider>
        {!isAdminRoute && !isAuthFullScreenRoute ? <StorefrontCeramicReliefBg /> : null}
        {children}
      </AuthProfileProvider>
    </SettingsProvider>
  );
}
