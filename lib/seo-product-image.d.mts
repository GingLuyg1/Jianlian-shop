export declare const DEFAULT_OG_IMAGE_ZH: "/assets/og-cover-v2.png";
export declare const DEFAULT_OG_IMAGE_EN: "/assets/og-cover-en-v2.png";

export declare function isSvgOrDataSvgImageUrl(value: unknown): boolean;
export declare function resolveSeoRasterImageForSvg(imageUrl: unknown): string | null;
export declare function resolveCategoryFallbackRasterImage(
  product?: { slug?: string | null; name?: string | null; categoryPath?: string | null } | null,
  categoryPath?: string | null
): string | null;
export declare function resolveStructuredDataProductImagePath(
  imageUrl: string | null | undefined,
  product?: { slug?: string | null; name?: string | null; categoryPath?: string | null } | null,
  locale?: "zh-CN" | "en",
  categoryPath?: string | null
): string;
