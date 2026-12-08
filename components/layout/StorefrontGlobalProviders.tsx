"use client";

import type { ReactNode } from "react";

import { AuthProfileProvider } from "@/components/auth/AuthProfileProvider";
import { SettingsProvider } from "@/components/settings/SettingsProvider";

/**
 * Root-level persistent storefront providers.
 * Both SettingsProvider and AuthProfileProvider have built-in mounted-context
 * guards, so nested providers in PublicLayout / ProductsPersistentProviders
 * become zero-cost pass-throughs and top-bar balance/auth never flash across
 * cross-section route navigations (e.g. /products/* <-> /api-otp <-> /account).
 */
export default function StorefrontGlobalProviders({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <SettingsProvider>
      <AuthProfileProvider>{children}</AuthProfileProvider>
    </SettingsProvider>
  );
}
