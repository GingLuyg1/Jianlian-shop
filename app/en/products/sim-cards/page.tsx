import SimCardsMallContent from "@/components/products/SimCardsMallContent";
import { productCategoryMetadata } from "@/lib/product-category-metadata";

export const metadata = productCategoryMetadata({
  title: "Global Roaming SIM & eSIM Cards (Giffgaff UK, Ultra Mobile, Rakuten, One NZ)",
  description:
    "International physical SIM cards, roaming eSIMs and top-up vouchers including Giffgaff UK, Ultra Mobile, Rakuten Mobile and global data plans.",
  path: "/en/products/sim-cards",
  locale: "en",
});

export default function EnSimCardsPage() {
  return <SimCardsMallContent />;
}
