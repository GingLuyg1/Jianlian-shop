/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === "production";
const scriptSrc = isProd
  ? "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://static.cloudflareinsights.com"
  : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com https://static.cloudflareinsights.com";

const buildCsp = (connectSrc, options = {}) =>
  [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    "form-action 'self' https:",
    scriptSrc,
    // P2-3 candidate tightening, evaluated in Report-Only first: forbid inline
    // event-handler attributes (onclick="..."); React handlers are unaffected.
    ...(options.reportOnly ? ["script-src-attr 'none'"] : []),
    "style-src 'self' 'unsafe-inline'",
    `img-src ${options.imgSrc || "'self' data: blob: https:"}`,
    "font-src 'self' data:",
    `connect-src ${connectSrc}`,
    "frame-src 'self' https://challenges.cloudflare.com",
    ...(options.reportOnly ? ["report-uri /api/security/csp-report"] : []),
  ].join("; ");

const SITE_CONNECT_SRC =
  "'self' https://*.supabase.co wss://*.supabase.co https://challenges.cloudflare.com https://cloudflareinsights.com";
// /tools runs client-side direct AI API Key checks against OpenAI/DeepSeek/Gemini/custom HTTPS endpoints
const TOOLS_CONNECT_SRC = "'self' https: wss://*.supabase.co";
// Admin ticket pages must never load arbitrary external https: images (prevents Admin IP Leak tracking pixels).
const ADMIN_STRICT_IMG_SRC = "'self' data: blob: https://*.supabase.co";

// Enforced policy: unchanged from the previously released policy (no new blocking).
const contentSecurityPolicy = buildCsp(SITE_CONNECT_SRC);
const toolsContentSecurityPolicy = buildCsp(TOOLS_CONNECT_SRC);
const adminTicketsContentSecurityPolicy = buildCsp(SITE_CONNECT_SRC, { imgSrc: ADMIN_STRICT_IMG_SRC });

// Report-Only candidate policy: observes the next tightening step without blocking anything.
const contentSecurityPolicyReportOnly = buildCsp(SITE_CONNECT_SRC, { reportOnly: true });
const toolsContentSecurityPolicyReportOnly = buildCsp(TOOLS_CONNECT_SRC, { reportOnly: true });
const adminContentSecurityPolicyReportOnly = buildCsp(SITE_CONNECT_SRC, {
  reportOnly: true,
  imgSrc: ADMIN_STRICT_IMG_SRC,
});

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "Content-Security-Policy-Report-Only", value: contentSecurityPolicyReportOnly },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
];

const nextConfig = {
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: process.env.SKIP_NEXT_TYPECHECK === "true",
  },
  experimental: {
    optimizePackageImports: ["lucide-react", "date-fns"],
    webpackMemoryOptimizations: true,
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },
  images: { unoptimized: true },
  async redirects() {
    return [
      {
        source: "/products/sms-code",
        destination: "/products/digital-accounts",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/assets/digital-steam.jpg",
        destination: "/assets/digital-steam.png",
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/tools",
        headers: securityHeaders.map((h) => {
          if (h.key === "Content-Security-Policy") return { key: h.key, value: toolsContentSecurityPolicy };
          if (h.key === "Content-Security-Policy-Report-Only") return { key: h.key, value: toolsContentSecurityPolicyReportOnly };
          return h;
        }),
      },
      {
        source: "/api/:path*",
        headers: [
          ...securityHeaders,
          { key: "Cache-Control", value: "no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      // Prevent any proxy/CDN caching or search indexing on private, auth, admin, checkout, and internal routes.
      ...[
        "/admin/:path*",
        "/account/:path*",
        "/auth/:path*",
        "/checkout",
        "/checkout/:path*",
        "/payment",
        "/payment/:path*",
        "/order-query",
        "/order-tracking",
        "/order-success",
        "/order-success/:path*",
        "/my-orders",
        "/login",
        "/register",
        "/forgot-password",
        "/reset-password",
        "/maintenance",
        "/r/:path*",
      ].map((source) => ({
        source,
        headers: [
          ...(source === "/admin/:path*"
            ? securityHeaders.map((h) =>
                h.key === "Content-Security-Policy-Report-Only"
                  ? { key: h.key, value: adminContentSecurityPolicyReportOnly }
                  : h
              )
            : securityHeaders),
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      })),
      // Enforce strict img-src on admin ticket pages to eliminate external tracking pixel IP leaks.
      ...["/admin/tickets", "/admin/tickets/:path*"].map((source) => ({
        source,
        headers: [
          ...securityHeaders.map((h) => {
            if (h.key === "Content-Security-Policy") {
              return { key: h.key, value: adminTicketsContentSecurityPolicy };
            }
            if (h.key === "Content-Security-Policy-Report-Only") {
              return { key: h.key, value: adminContentSecurityPolicyReportOnly };
            }
            return h;
          }),
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      })),
      // Never long-cache the /tutorials page HTML or RSC payload: every
      // deployment rotates _next/static/chunks/* hashes, and caching HTML
      // causes stale chunk 404 / blank-content hydration failures.
      {
        source: "/tutorials",
        headers: [
          ...securityHeaders,
          { key: "Cache-Control", value: "private, no-cache, no-store, max-age=0, must-revalidate" },
        ],
      },
      // Tutorial screenshots and brand assets rarely change: let browsers
      // reuse static media files for 7 days without matching the /tutorials page itself.
      {
        source: "/tutorials/:path+.:ext(png|jpg|jpeg|webp|gif|svg|ico|avif|mp4|webm|pdf)",
        headers: [
          ...securityHeaders,
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" },
        ],
      },
      {
        source: "/assets/:path*",
        headers: [
          ...securityHeaders,
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" },
        ],
      },
      {
        source: "/mascots/:path*",
        headers: [
          ...securityHeaders,
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
