"use client";

import type { ReactNode } from "react";

import { AuthProfileProvider } from "@/components/auth/AuthProfileProvider";
import { SettingsProvider } from "@/components/settings/SettingsProvider";

/**
 * Keeps public settings and auth/balance state mounted across `/products/*`
 * route transitions so switching level-1 categories never flashes the top bar
 * or resets logged-in balance state.
 */
export default function ProductsPersistentProviders({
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
