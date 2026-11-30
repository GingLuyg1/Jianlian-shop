import type { Metadata } from "next";

import AllProductsContent from "@/components/products/AllProductsContent";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "全部商品",
  description: "浏览 Jianlian Shop 当前在售的数字账号、AI 会员、礼品卡与国际 SIM 卡服务。",
  path: "/products/all",
});

export default function AllProductsPage() {
  return <AllProductsContent />;
}
