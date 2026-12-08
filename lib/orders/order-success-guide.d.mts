export type OrderSuccessGuideStep = {
  text: string;
  linkLabel?: string;
  linkHref?: string;
  suffix?: string;
};

export type OrderSuccessGuideTile = {
  kind: "internal" | "external" | "support" | "copy_script";
  icon: "book" | "graduation" | "orders" | "support" | "copy" | "rocket" | "guide" | "shield" | "key";
  title: string;
  sub: string;
  href: string;
};

export type OrderSuccessGuide = {
  mode: "physical" | "manual" | "automatic";
  badgeText: string;
  title: string;
  subtitle: string;
  warningText: string;
  manualScript: string;
  steps: OrderSuccessGuideStep[];
  tiles: OrderSuccessGuideTile[];
};

export declare function resolveTutorialForOrderProduct(
  productName: string | null | undefined
): { href: string; label: string; sub: string } | null;

export declare function resolveProductDetailHref(
  productSlug: string | null | undefined
): string;

export declare function buildOrderSuccessGuide(input: {
  orderNo: string;
  productName?: string | null;
  productSlug?: string | null;
  deliveryType?: string | null;
  isShippingOrder?: boolean;
}): OrderSuccessGuide;
