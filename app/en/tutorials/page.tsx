import type { Metadata } from "next";

import TutorialsPage from "@/app/tutorials/page";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Digital Product Guides & Tutorials (Gemini Pro, US Apple ID, Giffgaff eSIM & Gift Cards)",
  description:
    "Step-by-step guides for Gemini Pro & ChatGPT subscriptions, Giffgaff SIM/eSIM activation, US/Turkey Apple ID setup, and Google Play gift card redemption.",
  path: "/en/tutorials",
  locale: "en",
  alternatePaths: { zhPath: "/tutorials", enPath: "/en/tutorials" },
});

export default function EnTutorialsPage() {
  return <TutorialsPage />;
}
