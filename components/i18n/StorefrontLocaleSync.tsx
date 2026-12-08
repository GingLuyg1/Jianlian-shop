"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  applyStorefrontLocale,
  getSavedStorefrontLocale,
  suspendStorefrontTranslationForAdmin,
} from "@/lib/i18n/storefront-translator";

/**
 * Mounted once in RootLayout so EVERY storefront route — including standalone auth
 * pages (/login, /register, /forgot-password, /reset-password), /payment, /order-success,
 * Sonner toasts, and GlobalStorefrontLiveChat — honors the user's EN/zh-CN preference,
 * while strictly isolating /admin routes.
 */
export default function StorefrontLocaleSync() {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname?.startsWith("/admin")) {
      suspendStorefrontTranslationForAdmin();
      return;
    }

    if (pathname === "/en" || pathname?.startsWith("/en/")) {
      document.documentElement.lang = "en";
      applyStorefrontLocale("en");
      return;
    }

    const saved = getSavedStorefrontLocale();
    if (saved !== "zh-CN") {
      applyStorefrontLocale(saved);
    }
  }, [pathname]);

  return null;
}
