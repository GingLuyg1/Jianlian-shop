import type { Metadata } from "next";

import ToolsPage from "@/app/tools/page";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Free Online Digital Utilities (2FA TOTP Decoder, US Tax-Free Address, eSIM LPA & USDT Validator)",
  description:
    "Free client-side digital tools by Jianlian Shop: live 2FA TOTP authenticator code decoder, US tax-free billing address generator, eSIM LPA QR parser, AI API key tester, and USDT TRC20/BEP20 address validator.",
  path: "/en/tools",
  locale: "en",
  alternatePaths: { zhPath: "/tools", enPath: "/en/tools" },
});

export default function EnToolsPage() {
  return <ToolsPage />;
}
