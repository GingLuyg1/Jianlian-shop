import type { Metadata } from "next";

import ApiOtpPage from "@/app/api-otp/page";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "API Email OTP Service (134+ Platforms · Native Gmail Auto-Delivery)",
  description:
    "Buy native @gmail.com API OTP mailboxes across 134+ platforms (ChatGPT, Claude, Cursor, Telegram, Instagram, X, TikTok, AnyMail). Concurrent issuance with private proxy API polling.",
  path: "/en/api-otp",
  locale: "en",
  alternatePaths: { zhPath: "/api-otp", enPath: "/en/api-otp" },
});

export default function EnApiOtpPage() {
  return <ApiOtpPage />;
}
