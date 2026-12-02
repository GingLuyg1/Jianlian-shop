import { POST as canonicalProductStatusPost } from "@/app/api/admin/products/[id]/status/route";

type RouteContext = {
  params: Promise<{ productId: string }>;
};

// Delegate to the canonical /api/admin/products/[id]/status handler so activation readiness
// gates, service-role requirements, and cache revalidation stay single-sourced.
export async function POST(request: Request, props: RouteContext) {
  const { productId } = await props.params;
  return canonicalProductStatusPost(request, {
    params: Promise.resolve({ id: productId }),
  });
}
