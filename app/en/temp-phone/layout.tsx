import type { Metadata } from "next";

import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Global SMS Verification & Temp Phone Numbers (5SIM Instant Receive)",
  description:
    "Rent temporary SMS verification phone numbers across 150+ countries and 500+ apps (Telegram, OpenAI, Google, X, WhatsApp, Discord). Auto-refund if no SMS arrives.",
  path: "/en/temp-phone",
  locale: "en",
  alternatePaths: { zhPath: "/temp-phone", enPath: "/en/temp-phone" },
});

export default function EnTempPhoneLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
