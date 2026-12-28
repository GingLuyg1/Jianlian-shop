import type { Metadata } from "next";

import LoginPage from "@/app/login/page";
import { buildPageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  ...buildPageMetadata({
    title: "Sign In",
    description: "Sign in to your Jianlian Shop account to manage orders, balance, and API keys.",
    path: "/en/login",
    locale: "en",
    alternatePaths: { zhPath: "/login", enPath: "/en/login" },
  }),
  robots: { index: false, follow: false },
};

export default function EnLoginPage() {
  return <LoginPage />;
}
