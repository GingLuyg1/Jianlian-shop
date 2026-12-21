import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  evaluateAdminHostDecision,
  evaluateAdminMfaGate,
  extractHostHeaderHostname,
  isAdmin2FARequired,
  isAdminHostConfigured,
  isAdminHostRequest,
  parseAdminHosts,
} from "../lib/auth/admin-security-policy.mjs";

import {
  ADMIN_MFA_RECOVERY_CODE_COUNT,
  executeAdminMfaRecoveryUnbind,
  generateRecoveryCodeSet,
  hashRecoveryCode,
  normalizeRecoveryCode,
} from "../lib/auth/admin-mfa-recovery-core.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("[Host Guard] extractHostHeaderHostname normalizes port/case and rejects forged/malformed hosts", () => {
  assert.equal(extractHostHeaderHostname("admin.jianlian.shop"), "admin.jianlian.shop");
  assert.equal(extractHostHeaderHostname("ADMIN.JIANLIAN.SHOP:443"), "admin.jianlian.shop");
  assert.equal(extractHostHeaderHostname("127.0.0.1:3003"), "127.0.0.1");
  assert.equal(extractHostHeaderHostname("[::1]:3000"), "::1");

  // Multi-value / injection / spoofing attempts must fail closed
  assert.equal(extractHostHeaderHostname("admin.jianlian.shop,www.jianlian.shop"), "");
  assert.equal(extractHostHeaderHostname("admin.jianlian.shop evil.com"), "");
  assert.equal(extractHostHeaderHostname("admin.jianlian.shop@evil.com"), "");
  assert.equal(extractHostHeaderHostname("admin.jianlian.shop/admin"), "");
  assert.equal(extractHostHeaderHostname("admin.jianlian.shop?x=1"), "");
  assert.equal(extractHostHeaderHostname("admin.jianlian.shop:notaport"), "");
  assert.equal(extractHostHeaderHostname(""), "");
  assert.equal(extractHostHeaderHostname(null), "");
});

test("[Host Guard] empty ADMIN_HOST allows dev/compat mode; configured ADMIN_HOST enforces strict isolation", () => {
  assert.equal(isAdminHostConfigured({ ADMIN_HOST: "" }), false);
  assert.equal(isAdminHostRequest("www.jianlian.shop", { ADMIN_HOST: "" }), true);
  assert.deepEqual(
    evaluateAdminHostDecision({
      hostHeader: "www.jianlian.shop",
      pathname: "/admin/orders",
      adminHostEnv: "",
    }),
    { action: "allow", mode: "unconfigured" }
  );

  const env = { ADMIN_HOST: "admin.jianlian.shop" };
  assert.equal(isAdminHostConfigured(env), true);
  assert.deepEqual(parseAdminHosts("admin.jianlian.shop, admin2.jianlian.shop:443"), [
    "admin.jianlian.shop",
    "admin2.jianlian.shop",
  ]);
  assert.equal(isAdminHostRequest("admin.jianlian.shop", env), true);
  assert.equal(isAdminHostRequest("ADMIN.JIANLIAN.SHOP:443", env), true);
  assert.equal(isAdminHostRequest("www.jianlian.shop", env), false);
  assert.equal(isAdminHostRequest("127.0.0.1:3003", env), false);
});

test("[Host Guard] non-ADMIN_HOST blocks /admin* and /api/admin* with 404 while preserving storefront & smoke routes", () => {
  const adminHostEnv = "admin.jianlian.shop";

  for (const host of ["www.jianlian.shop", "jianlian.shop", "127.0.0.1:3002", "127.0.0.1:3003", "evil.example"]) {
    for (const adminPath of ["/admin", "/admin/", "/admin/orders", "/admin/security", "/api/admin", "/api/admin/orders", "/api/admin/mfa/recovery"]) {
      const decision = evaluateAdminHostDecision({ hostHeader: host, pathname: adminPath, adminHostEnv });
      assert.equal(decision.action, "not_found", `Expected 404 for ${host}${adminPath}`);
      assert.equal(decision.status, 404);
    }

    // Storefront and production-release.sh smoke endpoints MUST remain allowed (HTTP 200)
    for (const publicPath of ["/", "/login", "/api/health", "/products/demo", "/checkout", "/account/orders", "/api/orders"]) {
      const decision = evaluateAdminHostDecision({ hostHeader: host, pathname: publicPath, adminHostEnv });
      assert.equal(decision.action, "allow", `Expected allow for ${host}${publicPath}`);
    }
  }
});

test("[Host Guard] ADMIN_HOST enforces strict whitelist routing (root -> 302 /admin, C-end -> 404)", () => {
  const adminHostEnv = "admin.jianlian.shop";

  const rootDecision = evaluateAdminHostDecision({
    hostHeader: "admin.jianlian.shop",
    pathname: "/",
    adminHostEnv,
  });
  assert.deepEqual(rootDecision, {
    action: "redirect_admin_root",
    mode: "admin_host",
    status: 302,
    target: "/admin",
  });

  // Whitelisted admin console paths
  for (const allowedPath of [
    "/admin",
    "/admin/orders",
    "/admin/security",
    "/admin/mfa-verify",
    "/api/admin/orders",
    "/api/admin/mfa/status",
    "/api/admin/mfa/recovery",
    "/login",
    "/auth/callback",
    "/_next/static/chunks/main.js",
    "/favicon.ico",
    "/assets/logo.webp",
  ]) {
    const decision = evaluateAdminHostDecision({
      hostHeader: "admin.jianlian.shop",
      pathname: allowedPath,
      adminHostEnv,
    });
    assert.equal(decision.action, "allow", `Expected allow for admin host path ${allowedPath}`);
  }

  // Blocked C-end storefront & customer API paths
  for (const blockedPath of [
    "/register",
    "/checkout",
    "/products",
    "/products/chatgpt-plus",
    "/account",
    "/account/orders",
    "/api/orders",
    "/api/orders/JL20261221",
    "/api/payments/create",
    "/api/recharges",
    "/api/tickets",
    "/api/auth/register/send-code",
    "/promotion",
    "/cart",
  ]) {
    const decision = evaluateAdminHostDecision({
      hostHeader: "admin.jianlian.shop",
      pathname: blockedPath,
      adminHostEnv,
    });
    assert.equal(decision.action, "not_found", `Expected 404 for C-end path on admin host: ${blockedPath}`);
    assert.equal(decision.status, 404);
  }
});

test("[Host Guard Source Contract] middleware.ts & require-admin.ts NEVER read x-forwarded-host", () => {
  const mw = read("middleware.ts");
  const reqAdmin = read("lib/auth/require-admin.ts");
  const apiAuth = read("lib/admin/api-auth.ts");

  assert.doesNotMatch(mw, /headers\.get\(["']x-forwarded-host["']\)/i, "middleware.ts must NEVER read x-forwarded-host");
  assert.match(mw, /request\.headers\.get\(["']host["']\)/, "middleware.ts must read Host header");
  assert.match(mw, /evaluateAdminHostDecision/, "middleware.ts must evaluate Admin Host policy");

  assert.doesNotMatch(reqAdmin, /\.get\(["']x-forwarded-host["']\)/i, "require-admin.ts must NEVER read x-forwarded-host");
  assert.match(reqAdmin, /assertAdminHostAllowed/, "require-admin.ts must enforce Host check");
  assert.match(apiAuth, /assertAdminHostAllowed/, "api-auth.ts must enforce Host check");
});

test("[2FA Gate] ADMIN_REQUIRE_2FA defaults to false and enforces strict 3-state contract when true", () => {
  assert.equal(isAdmin2FARequired({}), false);
  assert.equal(isAdmin2FARequired({ ADMIN_REQUIRE_2FA: "false" }), false);
  assert.equal(isAdmin2FARequired({ ADMIN_REQUIRE_2FA: "true" }), true);
  assert.equal(isAdmin2FARequired({ ADMIN_REQUIRE_2FA: "1" }), true);

  // Disabled switch allows all
  assert.equal(
    evaluateAdminMfaGate({
      require2fa: false,
      currentLevel: "aal1",
      nextLevel: "aal1",
      pathname: "/api/admin/orders",
      kind: "api",
    }).allowed,
    true
  );

  // State 1: aal2 => allow all pages & APIs
  assert.equal(
    evaluateAdminMfaGate({
      require2fa: true,
      currentLevel: "aal2",
      nextLevel: "aal2",
      pathname: "/admin/orders",
      kind: "page",
    }).allowed,
    true
  );
  assert.equal(
    evaluateAdminMfaGate({
      require2fa: true,
      currentLevel: "aal2",
      nextLevel: "aal2",
      pathname: "/api/admin/orders",
      kind: "api",
    }).allowed,
    true
  );

  // State 2: aal1 && nextLevel === aal2 (enrolled, unverified)
  assert.equal(
    evaluateAdminMfaGate({
      require2fa: true,
      currentLevel: "aal1",
      nextLevel: "aal2",
      pathname: "/admin/mfa-verify",
      kind: "page",
    }).allowed,
    true
  );
  for (const p of ["/admin", "/admin/orders", "/admin/security"]) {
    const res = evaluateAdminMfaGate({
      require2fa: true,
      currentLevel: "aal1",
      nextLevel: "aal2",
      pathname: p,
      kind: "page",
    });
    assert.equal(res.allowed, false);
    assert.equal(res.code, "MFA_REQUIRED");
    assert.equal(res.redirectTo, "/admin/mfa-verify");
  }
  assert.equal(
    evaluateAdminMfaGate({
      require2fa: true,
      currentLevel: "aal1",
      nextLevel: "aal2",
      pathname: "/api/admin/mfa/recovery",
      kind: "api",
    }).allowed,
    true
  );
  for (const apiPath of ["/api/admin/orders", "/api/admin/mfa/recovery-codes", "/api/admin/mfa/status"]) {
    const res = evaluateAdminMfaGate({
      require2fa: true,
      currentLevel: "aal1",
      nextLevel: "aal2",
      pathname: apiPath,
      kind: "api",
    });
    assert.equal(res.allowed, false, `Expected ${apiPath} to be blocked in aal1->aal2`);
    assert.equal(res.status, 403);
    assert.equal(res.code, "MFA_REQUIRED");
  }

  // State 3: aal1 && nextLevel === aal1 (unenrolled / just unbound)
  assert.equal(
    evaluateAdminMfaGate({
      require2fa: true,
      currentLevel: "aal1",
      nextLevel: "aal1",
      pathname: "/admin/security",
      kind: "page",
    }).allowed,
    true
  );
  for (const p of ["/admin", "/admin/orders", "/admin/mfa-verify"]) {
    const res = evaluateAdminMfaGate({
      require2fa: true,
      currentLevel: "aal1",
      nextLevel: "aal1",
      pathname: p,
      kind: "page",
    });
    assert.equal(res.allowed, false);
    assert.equal(res.code, "MFA_ENROLL_REQUIRED");
    assert.equal(res.redirectTo, "/admin/security?setup=required");
  }
  for (const allowedApi of ["/api/admin/mfa/status", "/api/admin/mfa/recovery-codes"]) {
    assert.equal(
      evaluateAdminMfaGate({
        require2fa: true,
        currentLevel: "aal1",
        nextLevel: "aal1",
        pathname: allowedApi,
        kind: "api",
      }).allowed,
      true
    );
  }
  for (const blockedApi of ["/api/admin/orders", "/api/admin/users", "/api/admin/finance"]) {
    const res = evaluateAdminMfaGate({
      require2fa: true,
      currentLevel: "aal1",
      nextLevel: "aal1",
      pathname: blockedApi,
      kind: "api",
    });
    assert.equal(res.allowed, false);
    assert.equal(res.status, 403);
    assert.equal(res.code, "MFA_ENROLL_REQUIRED");
  }

  // Fail-closed on null/error AAL
  const errRes = evaluateAdminMfaGate({
    require2fa: true,
    currentLevel: null,
    nextLevel: null,
    pathname: "/api/admin/orders",
    kind: "api",
  });
  assert.equal(errRes.allowed, false);
  assert.equal(errRes.status, 403);
  assert.equal(errRes.code, "MFA_REQUIRED");
});

test("[Recovery Codes] generation, normalization, SHA-256 hashing, and unbind/revoke closed loop", async () => {
  const { codes, hashes } = generateRecoveryCodeSet();
  assert.equal(codes.length, ADMIN_MFA_RECOVERY_CODE_COUNT);
  assert.equal(hashes.length, 8);
  assert.equal(new Set(codes).size, 8);
  assert.equal(new Set(hashes).size, 8);

  // Stress-check 50 generated sets (400 codes) to guarantee zero alphabet out-of-bounds
  for (let round = 0; round < 50; round += 1) {
    const batch = generateRecoveryCodeSet();
    for (const c of batch.codes) {
      assert.match(c, /^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/);
    }
  }

  for (let i = 0; i < codes.length; i += 1) {
    assert.match(codes[i], /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.match(hashes[i], /^[0-9a-f]{64}$/);
    // Formatting tolerance: lowercase, spaces, no hyphens hash identically
    const variant = `  ${codes[i].toLowerCase().replaceAll("-", " ")}  `;
    assert.equal(hashRecoveryCode(variant), hashes[i]);
  }

  assert.equal(normalizeRecoveryCode(""), null);
  assert.equal(normalizeRecoveryCode("short"), null);
  assert.equal(normalizeRecoveryCode("ABCD-EFGH-!@#$"), null);

  // Successful closed-loop recovery unbind
  const callOrder = [];
  const auditEntries = [];
  const alerts = [];
  const deletedFactors = [];
  const chosenPlaintext = codes[0];

  const okOutcome = await executeAdminMfaRecoveryUnbind({
    userId: "user-admin-1",
    userEmail: "owner@example.com",
    recoveryCode: chosenPlaintext.toLowerCase(),
    consumeCode: async (_uid, codeHash) => {
      callOrder.push("consume");
      assert.equal(codeHash, hashes[0]);
      return { consumedId: "rec-row-1" };
    },
    listFactors: async () => {
      callOrder.push("list");
      return {
        factors: [
          { id: "factor-totp-1", factor_type: "totp", status: "verified" },
          { id: "factor-totp-2", factor_type: "totp", status: "unverified" },
        ],
      };
    },
    deleteFactor: async ({ id, userId }) => {
      callOrder.push(`delete:${id}`);
      deletedFactors.push({ id, userId });
      return {};
    },
    revokeRemainingCodes: async () => {
      callOrder.push("revoke_remaining");
      return { revokedCount: 7 };
    },
    writeAudit: async (entry) => {
      callOrder.push("audit");
      auditEntries.push(entry);
    },
    sendAlert: async (alert) => {
      callOrder.push("alert");
      alerts.push(alert);
    },
  });

  assert.equal(okOutcome.ok, true);
  assert.equal(okOutcome.deletedFactorCount, 2);
  assert.equal(okOutcome.revokedRemainingCount, 7);
  assert.equal(okOutcome.nextUrl, "/admin/security?setup=required");
  assert.deepEqual(callOrder, [
    "consume",
    "list",
    "delete:factor-totp-1",
    "delete:factor-totp-2",
    "revoke_remaining",
    "audit",
    "alert",
  ]);
  assert.equal(deletedFactors.length, 2);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].failed, false);

  // CRITICAL: audit log must NEVER contain plaintext recovery code or its hash
  const auditJson = JSON.stringify(auditEntries);
  assert.ok(!auditJson.includes(chosenPlaintext), "Audit log must NEVER contain plaintext recovery code");
  assert.ok(!auditJson.includes(normalizeRecoveryCode(chosenPlaintext)), "Audit log must NEVER contain normalized recovery code");
  assert.ok(!auditJson.includes(hashes[0]), "Audit log must NEVER contain recovery code hash");

  // Reused / invalid recovery code must fail without deleting factor or revoking other codes
  let touchedFactor = false;
  let touchedRevoke = false;
  const replayOutcome = await executeAdminMfaRecoveryUnbind({
    userId: "user-admin-1",
    recoveryCode: chosenPlaintext,
    consumeCode: async () => ({ consumedId: null }),
    listFactors: async () => {
      touchedFactor = true;
      return { factors: [] };
    },
    deleteFactor: async () => {
      touchedFactor = true;
      return {};
    },
    revokeRemainingCodes: async () => {
      touchedRevoke = true;
      return { revokedCount: 0 };
    },
    writeAudit: async (entry) => {
      assert.ok(!JSON.stringify(entry).includes(chosenPlaintext));
    },
  });
  assert.equal(replayOutcome.ok, false);
  assert.equal(replayOutcome.status, 400);
  assert.equal(replayOutcome.code, "INVALID_RECOVERY_CODE");
  assert.equal(touchedFactor, false);
  assert.equal(touchedRevoke, false);

  // Factor deletion failure must NOT wipe remaining recovery codes (anti-lockout)
  let revokedOnDeleteFailure = false;
  const delFailOutcome = await executeAdminMfaRecoveryUnbind({
    userId: "user-admin-1",
    recoveryCode: codes[1],
    consumeCode: async () => ({ consumedId: "rec-row-2" }),
    listFactors: async () => ({
      factors: [{ id: "factor-totp-1", factor_type: "totp", status: "verified" }],
    }),
    deleteFactor: async () => ({ error: new Error("upstream_502") }),
    revokeRemainingCodes: async () => {
      revokedOnDeleteFailure = true;
      return { revokedCount: 6 };
    },
    writeAudit: async () => {},
    sendAlert: async (alert) => {
      assert.equal(alert.failed, true);
    },
  });
  assert.equal(delFailOutcome.ok, false);
  assert.equal(delFailOutcome.status, 502);
  assert.equal(delFailOutcome.code, "MFA_DELETE_FACTOR_FAILED");
  assert.equal(revokedOnDeleteFailure, false);
});

test("[Security Contracts] Dual rate limits, aal2 regenerate guard, zero bypass cookies, nav mount, release smoke compat", () => {
  const recoveryRoute = read("app/api/admin/mfa/recovery/route.ts");
  assert.match(recoveryRoute, /assertAdminHostAllowed\(request\)/);
  assert.match(recoveryRoute, /checkRateLimit\("admin_mfa_recovery_ip"/);
  assert.match(recoveryRoute, /checkRateLimit\(\s*"admin_mfa_recovery_user"/);
  assert.match(recoveryRoute, /getServerAdminContext\(\{\s*request,\s*mfaMode:\s*"allow_recovery"\s*\}\)/);
  assert.match(recoveryRoute, /auth\.admin\.mfa\.deleteFactor/);
  assert.match(recoveryRoute, /revoke_admin_mfa_recovery_codes/);
  assert.match(recoveryRoute, /writeAdminAuditLog/);
  assert.match(recoveryRoute, /notifyTelegramAdminAlert/);
  // Strictly NO bypass cookie issuance anywhere in recovery flow
  assert.doesNotMatch(recoveryRoute, /cookies\.set|set-cookie/i, "Recovery route must NEVER issue any bypass cookie");

  const genRoute = read("app/api/admin/mfa/recovery-codes/route.ts");
  assert.match(genRoute, /aal\.currentLevel !== "aal2"/, "Regenerating recovery codes must strictly require aal2");
  assert.match(genRoute, /replace_admin_mfa_recovery_codes/);
  assert.doesNotMatch(genRoute, /cookies\.set|set-cookie/i);

  const nav = read("components/admin/admin-navigation.ts");
  assert.match(nav, /"\/admin\/security"/, "Admin navigation must mount /admin/security");

  const releaseScript = read("scripts/production-release.sh");
  assert.match(releaseScript, /ADMIN_HOST/);
  assert.match(releaseScript, /ADMIN_REQUIRE_2FA/);
  assert.match(releaseScript, /for path in \/api\/health \/ \/login;/);

  const migration = read("supabase/migrations/20261221140000_admin_mfa_recovery_codes.sql");
  assert.match(migration, /set local lock_timeout\s*=\s*'5s'/i);
  assert.match(migration, /set local statement_timeout\s*=\s*'30s'/i);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on table public\.admin_mfa_recovery_codes from public, anon, authenticated/i);
  assert.match(migration, /where user_id = p_user_id[\s\S]*and code_hash = p_code_hash[\s\S]*and used_at is null/i);
});
