import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/products/", "/tutorials", "/faq", "/assets/"],
        disallow: [
          "/account/",
          "/admin",
          "/api/",
          "/tickets",
          "/login",
          "/register",
          "/forgot-password",
          "/reset-password",
          "/checkout",
          "/payment",
          "/order-success",
          "/order-tracking",
          "/order-query",
          "/my-orders",
          "/promotion",
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
