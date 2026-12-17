import { notFound } from "next/navigation";

import GiftCardPreviewClient from "./GiftCardPreviewClient";

export const dynamic = "force-dynamic";

export default function GiftCardDeliveryPreviewPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  return <GiftCardPreviewClient />;
}
