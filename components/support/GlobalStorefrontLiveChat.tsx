"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

import { AuthProfileProvider } from "@/components/auth/AuthProfileProvider";
import { SettingsProvider, usePublicSettings } from "@/components/settings/SettingsProvider";

const LiveChatBubbleWidget = dynamic(() => import("@/components/support/LiveChatBubbleWidget"), {
  ssr: false,
});

const SUPPORT_TELEGRAM_URL = "https://t.me/Efiliil";
const SUPPORT_TELEGRAM_GROUP_URL = "https://t.me/Jianlianshop";
const SUPPORT_TELEGRAM_CHANNEL_URL = "https://t.me/JianlianTz";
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
  const supportTelegramUrl = resolveSupportTelegramUrl(settings.support_telegram);
  const supportHours = settings.support_hours?.trim() || SUPPORT_HOURS;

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
