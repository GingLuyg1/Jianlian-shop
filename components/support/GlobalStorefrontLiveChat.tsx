"use client";

import { type ComponentType, useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { AuthProfileProvider } from "@/components/auth/AuthProfileProvider";
import { SettingsProvider, usePublicSettings } from "@/components/settings/SettingsProvider";

type LiveChatBubbleWidgetProps = {
  supportTelegramUrl: string;
  supportTelegramGroupUrl: string;
  supportTelegramChannelUrl: string;
  supportHours: string;
};

let cachedLiveChatWidget: ComponentType<LiveChatBubbleWidgetProps> | null = null;
let liveChatWidgetPromise: Promise<ComponentType<LiveChatBubbleWidgetProps>> | null = null;

function loadLiveChatBubbleWidget(): Promise<ComponentType<LiveChatBubbleWidgetProps>> {
  if (cachedLiveChatWidget) return Promise.resolve(cachedLiveChatWidget);
  if (!liveChatWidgetPromise) {
    liveChatWidgetPromise = import("@/components/support/LiveChatBubbleWidget").then((mod) => {
      cachedLiveChatWidget = mod.default;
      return mod.default;
    });
  }
  return liveChatWidgetPromise;
}

const SUPPORT_TELEGRAM_URL = "https://t.me/Efiliil";
const SUPPORT_TELEGRAM_GROUP_URL = "https://t.me/XiluHub";
const SUPPORT_TELEGRAM_CHANNEL_URL = "https://t.me/XiluHubTZ";
const SUPPORT_HOURS = "12:00 - 24:00 (GMT+8)";

const HIDDEN_ROUTE_PREFIXES = [
  "/admin",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/maintenance",
  "/preview",
];

function isHiddenLiveChatPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return HIDDEN_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function resolveSupportTelegramUrl(value: string | undefined) {
  const trimmed = (value ?? "").trim();
  return /^https:\/\/[^\s]+$/i.test(trimmed) ? trimmed : SUPPORT_TELEGRAM_URL;
}

function StorefrontLiveChatInner() {
  const { settings } = usePublicSettings();
  const [LiveChatBubbleWidget, setLiveChatBubbleWidget] =
    useState<ComponentType<LiveChatBubbleWidgetProps> | null>(() => cachedLiveChatWidget);
  const supportTelegramUrl = resolveSupportTelegramUrl(settings.support_telegram);
  const supportHours = settings.support_hours?.trim() || SUPPORT_HOURS;

  // Defer loading the interactive live-chat bubble until after client mount
  // instead of disabling SSR via next/dynamic, which injects
  // BAILOUT_TO_CLIENT_SIDE_RENDERING markers into every SSR page.
  useEffect(() => {
    if (LiveChatBubbleWidget) return;
    let active = true;
    void loadLiveChatBubbleWidget()
      .then((comp) => {
        if (active) setLiveChatBubbleWidget(() => comp);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [LiveChatBubbleWidget]);

  if (!LiveChatBubbleWidget) return null;

  return (
    <LiveChatBubbleWidget
      supportTelegramUrl={supportTelegramUrl}
      supportTelegramGroupUrl={SUPPORT_TELEGRAM_GROUP_URL}
      supportTelegramChannelUrl={SUPPORT_TELEGRAM_CHANNEL_URL}
      supportHours={supportHours}
    />
  );
}

export default function GlobalStorefrontLiveChat() {
  const pathname = usePathname();
  if (isHiddenLiveChatPath(pathname)) return null;

  return (
    <SettingsProvider>
      <AuthProfileProvider>
        <StorefrontLiveChatInner />
      </AuthProfileProvider>
    </SettingsProvider>
  );
}
