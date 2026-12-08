import type { Metadata } from "next";

import AllProductsContent from "@/components/products/AllProductsContent";
import { productCategoryMetadata } from "@/lib/product-category-metadata";

export const metadata: Metadata = productCategoryMetadata({
  title: "All Digital Products — Buy with USDT & Instant Auto-Delivery",
  description:
    "Browse all in-stock digital products on Jianlian Shop: ChatGPT & Gemini AI plans, verified Apple IDs & social accounts, global gift cards, and international SIM/eSIM cards.",
  path: "/en/products/all",
  locale: "en",
});

export default function EnAllProductsPage() {
  return <AllProductsContent />;
}
