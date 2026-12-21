import type { Metadata } from "next";

import AllProductsContent from "@/components/products/AllProductsContent";
import { buildPageMetadata } from "@/lib/seo";
import { loadAllProductsSsrData } from "@/lib/seo/catalog-ssr";

export const dynamic = "force-dynamic";

export const metadata: Metadata = buildPageMetadata({
  title: "全部商品",
  description:
    "浏览 Jianlian Shop 全站现货数字商品目录：AI 会员充值、精选数字社媒账号、全球礼品卡/充值卡与国际 SIM 卡，支持按分类、关键词与库存筛选。",
  path: "/products/all",
  alternatePaths: { zhPath: "/products/all", enPath: "/en/products/all" },
});

export default async function AllProductsPage() {
  const ssrData = await loadAllProductsSsrData(1, 48);
  return (
    <AllProductsContent
      initialCategories={ssrData.categories}
      initialProducts={ssrData.products}
      initialTotal={ssrData.total}
      initialTotalPages={ssrData.totalPages}
    />
  );
}
