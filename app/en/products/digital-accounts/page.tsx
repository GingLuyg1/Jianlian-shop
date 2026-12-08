import DigitalAccountsMallContent from "@/components/products/DigitalAccountsMallContent";
import { productCategoryMetadata } from "@/lib/product-category-metadata";

export const metadata = productCategoryMetadata({
  title: "Digital & Social Accounts (US/TR Apple ID, Outlook, Telegram, Threads) — USDT",
  description:
    "Curated private digital accounts including US & Turkey aged Apple IDs, Outlook/Gmail, Telegram & Threads accounts with automated instant delivery.",
  path: "/en/products/digital-accounts",
  locale: "en",
});

export default function EnDigitalAccountsPage() {
  return <DigitalAccountsMallContent />;
}
