import type { Metadata } from "next";

import {
  generateLocalizedProductMetadata,
  ProductSeoLayoutShell,
} from "@/components/products/ProductSeoShell";

type ProductRouteProps = {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
};

type ProductRouteContext = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata(props: ProductRouteContext): Promise<Metadata> {
  const params = await props.params;
  return generateLocalizedProductMetadata(params.id, "zh-CN");
}

export default async function ProductDetailLayout(props: ProductRouteProps) {
  const params = await props.params;
  return (
    <ProductSeoLayoutShell rawId={params.id} locale="zh-CN">
      {props.children}
    </ProductSeoLayoutShell>
  );
}
