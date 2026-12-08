import type { Metadata } from "next";

import {
  generateLocalizedProductMetadata,
  ProductSeoLayoutShell,
} from "@/components/products/ProductSeoShell";

type EnProductRouteProps = {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
};

type EnProductRouteContext = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata(props: EnProductRouteContext): Promise<Metadata> {
  const params = await props.params;
  return generateLocalizedProductMetadata(params.id, "en");
}

export default async function EnProductDetailLayout(props: EnProductRouteProps) {
  const params = await props.params;
  return (
    <ProductSeoLayoutShell rawId={params.id} locale="en">
      {props.children}
    </ProductSeoLayoutShell>
  );
}
