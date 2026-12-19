import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  ADMIN_MODULE_PERMISSION_KEYS,
  hasAdminModulePermission,
  validateAdminModulePermissionsInput,
} from "../../lib/admin/admin-module-permissions.mjs";
import {
  PUBLIC_OTP_LINK_MAX_AGE_MS,
  PUBLIC_OTP_UPSTREAM_POLL_WINDOW_MS,
  evaluatePublicOtpAccess,
} from "../../lib/providers/fivemail/public-otp-access.mjs";
import {
  sanitizeCspDocumentPath,
  sanitizeCspUrlToOrigin,
  summarizeCspReports,
} from "../../lib/security/csp-report.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("[P2-1] admin module permission matrix enforces fail-closed rules", () => {
  const superAdmin = { status: "active", admin_level: "super_admin", permissions: {} };
  for (const key of ADMIN_MODULE_PERMISSION_KEYS) {
    assert.equal(hasAdminModulePermission(superAdmin, key), true);
  }
  assert.equal(hasAdminModulePermission(superAdmin, "unknown.key"), false);

  const regularAdmin = {
    status: "active",
    admin_level: "admin",
    permissions: { "inventory.write": true, "orders.status": "true", "reports.export": false },
  };
  assert.equal(hasAdminModulePermission(regularAdmin, "inventory.write"), true);
  assert.equal(hasAdminModulePermission(regularAdmin, "orders.status"), false);
  assert.equal(hasAdminModulePermission(regularAdmin, "orders.delivery"), false);
  assert.equal(hasAdminModulePermission(regularAdmin, "reports.export"), false);

  assert.equal(hasAdminModulePermission({ status: "disabled", admin_level: "super_admin", permissions: {} }, "inventory.write"), false);
  assert.equal(hasAdminModulePermission(null, "inventory.write"), false);

  assert.deepEqual(validateAdminModulePermissionsInput({ "inventory.write": true, "reports.export": false }), {
    ok: true,
    value: { "inventory.write": true, "reports.export": false },
  });
  assert.equal(validateAdminModulePermissionsInput({ "inventory.write": "true" }).ok, false);
  assert.equal(validateAdminModulePermissionsInput({ "bad.key": true }).ok, false);
  assert.equal(validateAdminModulePermissionsInput(["inventory.write"]).ok, false);
});

test("[P2-1] protected admin Route Handlers wire checkAdminModulePermission", () => {
  const routes = [
    ["app/api/admin/inventory/route.ts", "inventory.write"],
    ["app/api/admin/orders/[orderId]/route.ts", "orders.status"],
    ["app/api/admin/orders/[orderId]/items/[itemId]/deliver/route.ts", "orders.delivery"],
    ["app/api/admin/reports/export/route.ts", "reports.export"],
  ];
  for (const [rel, perm] of routes) {
    const src = readRel(rel);
    assert.match(src, /checkAdminModulePermission\(/, `${rel} must call checkAdminModulePermission`);
    assert.ok(src.includes(`"${perm}"`), `${rel} must require ${perm}`);
  }
});

test("[P2-2] public OTP access enforces revocation, 30d expiry, 7d poll window, and isolates eco_transfer_otps", () => {
  const now = Date.parse("2026-12-17T00:00:00Z");
  const activeOrder = { status: "delivered", payment_status: "paid" };

  assert.deepEqual(evaluatePublicOtpAccess({ createdAt: new Date(now - 60_000).toISOString(), order: null, nowMs: now }), {
    allowed: false,
    reason: "revoked",
  });
  assert.deepEqual(
    evaluatePublicOtpAccess({ createdAt: new Date(now - 60_000).toISOString(), order: { status: "refunded", payment_status: "paid" }, nowMs: now }),
    { allowed: false, reason: "revoked" }
  );
  assert.deepEqual(
    evaluatePublicOtpAccess({ createdAt: new Date(now - 60_000).toISOString(), order: { status: "cancelled", payment_status: "unpaid" }, nowMs: now }),
    { allowed: false, reason: "revoked" }
  );
  assert.deepEqual(
    evaluatePublicOtpAccess({ createdAt: new Date(now - 60_000).toISOString(), order: { status: "delivered", payment_status: "refunded" }, nowMs: now }),
    { allowed: false, reason: "revoked" }
  );
  assert.deepEqual(
    evaluatePublicOtpAccess({ createdAt: new Date(now - PUBLIC_OTP_LINK_MAX_AGE_MS - 1000).toISOString(), order: activeOrder, nowMs: now }),
    { allowed: false, reason: "expired" }
  );
  assert.deepEqual(
    evaluatePublicOtpAccess({
      createdAt: new Date(now - PUBLIC_OTP_UPSTREAM_POLL_WINDOW_MS - 1000).toISOString(),
      order: activeOrder,
      nowMs: now,
    }),
    { allowed: true, upstreamPollAllowed: false }
  );
  assert.deepEqual(
    evaluatePublicOtpAccess({ createdAt: new Date(now - 3600_000).toISOString(), order: activeOrder, nowMs: now }),
    { allowed: true, upstreamPollAllowed: true }
  );

  const routeSrc = readRel("app/api/otp/[token]/route.ts");
  assert.ok(routeSrc.includes("api_otp_mailboxes"));
  assert.equal(routeSrc.includes("eco_transfer_otps"), false, "/api/otp/[token] must never touch eco_transfer_otps");
});

test("[P2-3] CSP report sanitizer strips tokens/queries and next.config.js uses non-blocking Report-Only", () => {
  assert.equal(sanitizeCspUrlToOrigin("https://evil.example/script.js?token=secret123"), "https://evil.example");
  assert.equal(sanitizeCspUrlToOrigin("inline"), "inline");
  assert.equal(
    sanitizeCspDocumentPath("https://www.jianlian.shop/api/otp/abcdef1234567890abcdef1234567890?format=text"),
    "/api/otp/:id"
  );

  const legacy = summarizeCspReports({
    "csp-report": {
      "effective-directive": "script-src-attr",
      "blocked-uri": "inline",
      "document-uri": "https://www.jianlian.shop/account?foo=bar",
      disposition: "report",
    },
  });
  assert.deepEqual(legacy, [
    { directive: "script-src-attr", blocked: "inline", documentPath: "/account", disposition: "report" },
  ]);

  const nextCfg = readRel("next.config.js");
  assert.ok(nextCfg.includes("Content-Security-Policy-Report-Only"));
  assert.ok(nextCfg.includes("script-src-attr 'none'"));
  assert.ok(nextCfg.includes("report-uri /api/security/csp-report"));
});

test("[P2-3] next.config.js enforces strict img-src on /admin/tickets and Report-Only strict img-src on /admin/:path*", async () => {
  const nextConfig = (await import("../../next.config.js")).default;
  const headerRules = await nextConfig.headers();

  const ticketRule = headerRules.find((rule) => rule.source === "/admin/tickets");
  assert.ok(ticketRule, "Expected /admin/tickets header rule");
  const ticketCsp = ticketRule.headers.find((h) => h.key === "Content-Security-Policy")?.value || "";
  assert.ok(ticketCsp.includes("img-src 'self' data: blob: https://*.supabase.co;"));
  assert.equal(ticketCsp.includes("img-src 'self' data: blob: https:;"), false);

  const adminRule = headerRules.find((rule) => rule.source === "/admin/:path*");
  assert.ok(adminRule, "Expected /admin/:path* header rule");
  const adminReportOnly = adminRule.headers.find((h) => h.key === "Content-Security-Policy-Report-Only")?.value || "";
  assert.ok(adminReportOnly.includes("img-src 'self' data: blob: https://*.supabase.co;"));

  const globalRule = headerRules.find((rule) => rule.source === "/:path*");
  const globalCsp = globalRule.headers.find((h) => h.key === "Content-Security-Policy")?.value || "";
  assert.ok(globalCsp.includes("img-src 'self' data: blob: https:;"), "Public storefront img-src must stay intact");
});
