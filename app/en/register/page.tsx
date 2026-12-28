import type { Metadata } from "next";

import RegisterPage from "@/app/register/page";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = {
  ...buildPageMetadata({
    title: "Create Account",
    description: "Register a Jianlian Shop account for faster checkout, balance payments, and order tracking.",
    path: "/en/register",
    locale: "en",
    alternatePaths: { zhPath: "/register", enPath: "/en/register" },
  }),
  robots: { index: false, follow: false },
};

export default function EnRegisterPage() {
  return <RegisterPage />;
}
