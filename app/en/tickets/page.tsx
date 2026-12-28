import type { Metadata } from "next";

import TicketsPage from "@/app/tickets/page";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Support Tickets & After-Sales Help Center",
  description:
    "Submit and track support tickets for orders, deliveries, refunds, and technical questions. Our team responds within 24 hours.",
  path: "/en/tickets",
  locale: "en",
  alternatePaths: { zhPath: "/tickets", enPath: "/en/tickets" },
});

export default function EnTicketsPage() {
  return <TicketsPage />;
}
