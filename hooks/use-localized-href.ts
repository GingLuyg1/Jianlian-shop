"use client";

import { useCallback } from "react";
import { usePathname } from "next/navigation";

import { localizeStorefrontHref } from "@/lib/seo/catalog-seo-content";

/**
 * Returns a helper that prefixes whitelisted storefront routes with `/en`
 * when the current pathname is under the English storefront.
 */
export function useLocalizedStorefrontHref() {
  const pathname = usePathname() || "/";
  const locale = pathname === "/en" || pathname.startsWith("/en/") ? "en" : "zh-CN";
  return useCallback((href: string) => localizeStorefrontHref(href, locale), [locale]);
}
