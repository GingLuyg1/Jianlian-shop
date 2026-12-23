export function isHiddenCatalogCarrierSlug(slug: string | null | undefined): boolean;

export function isHiddenCatalogCarrierProduct(
  row:
    | {
        slug?: string | null;
        metadata?: Record<string, unknown> | null;
      }
    | null
    | undefined
): boolean;
