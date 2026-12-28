import type { Metadata } from "next";

import AccountOrdersPage from "@/app/account/orders/page";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = {
  ...buildPageMetadata({
    title: "My Orders & Order Lookup",
    description:
      "Check your Jianlian Shop order history, delivery status, and digital codes securely.",
    path: "/en/orders",
    locale: "en",
    alternatePaths: { zhPath: "/account/orders", enPath: "/en/orders" },
  }),
  robots: { index: false, follow: false },
};

export default function EnOrdersPage() {
  return <AccountOrdersPage />;
}
