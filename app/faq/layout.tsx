import type { Metadata } from "next";

import { buildPageMetadata } from "@/lib/seo";
import { FAQ_SEO_DESCRIPTION, FAQ_SEO_TITLE } from "@/lib/seo/faq-content";

export const metadata: Metadata = buildPageMetadata({
  title: FAQ_SEO_TITLE,
  description: FAQ_SEO_DESCRIPTION,
  path: "/faq",
  noIndex: false,
});

export default function FaqLayout({ children }: { children: React.ReactNode }) {
  return children;
}
