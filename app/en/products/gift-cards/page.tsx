import GiftCardsMallContent from "@/components/products/GiftCardsMallContent";
import { productCategoryMetadata } from "@/lib/product-category-metadata";

export const metadata = productCategoryMetadata({
  title: "Global Gift Cards & Top-Up PINs (Google Play, Apple, Steam, PSN) — Buy with USDT",
  description:
    "Buy Google Play UK/US/Global, Apple App Store, Steam, PlayStation, Xbox & Nintendo gift cards online with USDT (BEP20/TRC20) and instant automated PIN delivery.",
  path: "/en/products/gift-cards",
  locale: "en",
});

export default function EnGiftCardsPage() {
  return <GiftCardsMallContent />;
}
