import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { generateKeyPairSync } from "node:crypto";

import {
  buildHttpCanonicalString,
  buildOtpAntiPhishingText,
  buildSignedEcoHttpHeaders,
  buildSourceFreezeProofMessage,
  ECO_ERROR_CODES,
  ECO_INTERNAL_FINALIZE_PATH,
  ECO_INTERNAL_REFUND_PATH,
  ECO_SITE_ID,
  generateEcoNonce,
  generateTransferId,
  isValidOwnerTgId,
  normalizeEcoEmail,
  sha256LowerHex,
  signEd25519Base64,
  verifyEd25519Base64,
  verifyIncomingEcoHttpRequest,
} from "../../lib/eco-transfer/protocol.mjs";

const root = process.cwd();

function readText(relPath) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

function walkFiles(dir, result = []) {
  if (!fs.existsSync(dir)) return result;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, result);
    } else if (entry.isFile()) {
      result.push(full);
    }
  }
  return result;
}

test("Source-contract guard: Jianlian physically prohibits ANY inbound cross-site transfer table, RPC, API route, or UI", () => {
  // 1. No inbound route files anywhere under app/
  const forbiddenRouteFiles = [
    "app/api/internal/eco-transfer/credit/route.ts",
    "app/api/internal/eco-transfer/lookup-email/route.ts",
    "app/internal/eco-transfer/credit/route.ts",
    "app/internal/eco-transfer/lookup-email/route.ts",
    "app/internal/eco-transfer/finalize/route.ts",
    "app/internal/eco-transfer/refund/route.ts",
  ];
  for (const rel of forbiddenRouteFiles) {
    assert.equal(fs.existsSync(path.join(root, rel)), false, `Forbidden route must not exist: ${rel}`);
  }

  // 2. Frozen outbound-only routes MUST exist at exact Spec v1.2 paths
  const requiredRouteFiles = [
    "app/api/eco-transfer/status/route.ts",
    "app/api/eco-transfer/send-otp/route.ts",
    "app/api/eco-transfer/submit/route.ts",
    "app/api/internal/eco-transfer/finalize/route.ts",
    "app/api/internal/eco-transfer/refund/route.ts",
  ];
  for (const rel of requiredRouteFiles) {
    assert.equal(fs.existsSync(path.join(root, rel)), true, `Required outbound route missing: ${rel}`);
  }

  // 3. Scan all migrations, app/, lib/, components/ to ensure zero inbound table/RPC definitions exist
  const scanDirs = ["supabase/migrations", "app", "lib", "components"];
  const forbiddenPatterns = [
    /\beco_transfer_in\b/i,
    /\bcredit_eco_transfer/i,
    /\/eco-transfer\/credit\b/i,
    /\/eco-transfer\/lookup-email\b/i,
  ];
  for (const relDir of scanDirs) {
    for (const full of walkFiles(path.join(root, relDir))) {
      const content = fs.readFileSync(full, "utf8");
      const rel = path.relative(root, full).replaceAll("\\", "/");
      for (const pat of forbiddenPatterns) {
        assert.doesNotMatch(content, pat, `Inbound cross-site pattern ${pat} found in ${rel}`);
      }
    }
  }

  // 4. Frontend modal & pages strictly wire outbound-only targets (weavetok / naifuair)
  const modalSrc = readText("components/eco-transfer/EcoTransferOutModal.tsx");
  assert.match(modalSrc, /生态余额单向转出/);
  assert.match(modalSrc, /weavetok/);
  assert.match(modalSrc, /naifuair/);
  assert.doesNotMatch(modalSrc, /转入本站|从其他站转入|跨站入账/);

  const accountPage = readText("app/account/page.tsx");
  const promoPage = readText("app/promotion/page.tsx");
  assert.match(accountPage, /EcoTransferOutModal/);
  assert.match(accountPage, /defaultFundSource="paid_balance"/);
  assert.match(promoPage, /EcoTransferOutModal/);
  assert.match(promoPage, /defaultFundSource="matured_commission"/);
});

test("Spec v1.2 Ed25519 HTTP signing, exact path verification, +/-60s window, standard base64, and persistent nonce replay guard", async () => {
  const hubKeys = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const otherKeys = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const nowUnix = 1797420000;
  const rawBody = Buffer.from(
    JSON.stringify({
      transfer_id: "eco_jl_wt_0123456789abcdef0123",
      dst_ledger_id: "wt_ledger_999",
      completed_at: nowUnix,
    }),
    "utf8",
  );
  const nonce = generateEcoNonce();

  // Canonical string check: exact LF-delimited 6 lines with no trailing newline
  const canonical = buildHttpCanonicalString({
    method: "POST",
    pathWithQuery: ECO_INTERNAL_FINALIZE_PATH,
    timestamp: nowUnix,
    nonce,
    rawBody,
  });
  assert.equal(canonical.endsWith("\n"), false);
  const lines = canonical.split("\n");
  assert.equal(lines.length, 6);
  assert.equal(lines[0], "v1");
  assert.equal(lines[1], "POST");
  assert.equal(lines[2], "/api/internal/eco-transfer/finalize");
  assert.equal(lines[3], String(nowUnix));
  assert.equal(lines[4], nonce);
  assert.equal(lines[5], sha256LowerHex(rawBody));

  const headers = buildSignedEcoHttpHeaders({
    caller: "hub",
    keyId: "hub-v1",
    method: "POST",
    pathWithQuery: ECO_INTERNAL_FINALIZE_PATH,
    rawBody,
    privateKeyPem: hubKeys.privateKey,
    timestamp: nowUnix,
    nonce,
  });

  // Standard RFC 4648 base64 (88 chars ending with ==)
  assert.match(headers["X-Eco-Signature"], /^[A-Za-z0-9+/]{86}==$/);

  const seenNonces = new Set();
  const consumeNonce = async (caller, n) => {
    const k = `${caller}:${n}`;
    if (seenNonces.has(k)) return false;
    seenNonces.add(k);
    return true;
  };

  // Valid request succeeds
  const okRes = await verifyIncomingEcoHttpRequest({
    method: "POST",
    pathWithQuery: ECO_INTERNAL_FINALIZE_PATH,
    headers,
    rawBodyBytes: rawBody,
    publicKeyByCaller: { hub: hubKeys.publicKey },
    nowUnix: nowUnix + 15,
    consumeNonce,
  });
  assert.equal(okRes.ok, true);

  // Replay with same nonce MUST fail with SIGNATURE_INVALID
  const replayRes = await verifyIncomingEcoHttpRequest({
    method: "POST",
    pathWithQuery: ECO_INTERNAL_FINALIZE_PATH,
    headers,
    rawBodyBytes: rawBody,
    publicKeyByCaller: { hub: hubKeys.publicKey },
    nowUnix: nowUnix + 16,
    consumeNonce,
  });
  assert.equal(replayRes.ok, false);
  assert.equal(replayRes.code, ECO_ERROR_CODES.SIGNATURE_INVALID);

  // Path mismatch (/internal/... vs /api/internal/...) MUST fail
  const wrongPathRes = await verifyIncomingEcoHttpRequest({
    method: "POST",
    pathWithQuery: "/internal/eco-transfer/finalize",
    headers: buildSignedEcoHttpHeaders({
      caller: "hub",
      keyId: "hub-v1",
      method: "POST",
      pathWithQuery: ECO_INTERNAL_FINALIZE_PATH,
      rawBody,
      privateKeyPem: hubKeys.privateKey,
      timestamp: nowUnix,
      nonce: generateEcoNonce(),
    }),
    rawBodyBytes: rawBody,
    publicKeyByCaller: { hub: hubKeys.publicKey },
    nowUnix,
    consumeNonce,
  });
  assert.equal(wrongPathRes.ok, false);

  // Tampered raw body (even single whitespace difference) MUST fail
  const freshHeaders = buildSignedEcoHttpHeaders({
    caller: "hub",
    keyId: "hub-v1",
    method: "POST",
    pathWithQuery: ECO_INTERNAL_REFUND_PATH,
    rawBody,
    privateKeyPem: hubKeys.privateKey,
    timestamp: nowUnix,
    nonce: generateEcoNonce(),
  });
  const tamperedRes = await verifyIncomingEcoHttpRequest({
    method: "POST",
    pathWithQuery: ECO_INTERNAL_REFUND_PATH,
    headers: freshHeaders,
    rawBodyBytes: Buffer.concat([rawBody, Buffer.from(" ")]),
    publicKeyByCaller: { hub: hubKeys.publicKey },
    nowUnix,
    consumeNonce,
  });
  assert.equal(tamperedRes.ok, false);

  // Timestamp outside +/-60s skew MUST fail
  const staleRes = await verifyIncomingEcoHttpRequest({
    method: "POST",
    pathWithQuery: ECO_INTERNAL_REFUND_PATH,
    headers: freshHeaders,
    rawBodyBytes: rawBody,
    publicKeyByCaller: { hub: hubKeys.publicKey },
    nowUnix: nowUnix + 61,
    consumeNonce,
  });
  assert.equal(staleRes.ok, false);

  // Non-hub caller MUST fail even with valid signature
  const nonHubHeaders = buildSignedEcoHttpHeaders({
    caller: "weavetok",
    keyId: "weavetok-v1",
    method: "POST",
    pathWithQuery: ECO_INTERNAL_FINALIZE_PATH,
    rawBody,
    privateKeyPem: otherKeys.privateKey,
    timestamp: nowUnix,
    nonce: generateEcoNonce(),
  });
  const nonHubRes = await verifyIncomingEcoHttpRequest({
    method: "POST",
    pathWithQuery: ECO_INTERNAL_FINALIZE_PATH,
    headers: nonHubHeaders,
    rawBodyBytes: rawBody,
    publicKeyByCaller: { hub: hubKeys.publicKey, weavetok: otherKeys.publicKey },
    nowUnix,
    consumeNonce,
  });
  assert.equal(nonHubRes.ok, false);

  // Base64url (stripped padding or URL-safe chars) MUST be rejected
  const strippedSig = freshHeaders["X-Eco-Signature"].replace(/=+$/, "");
  assert.equal(verifyEd25519Base64(canonical, strippedSig, hubKeys.publicKey), false);
});

test("Spec v1.2 source_freeze_proof, int64 timestamps, owner_tg_id string check, one-way valve, and anti-phishing OTP text", () => {
  const jlKeys = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  // One-way valve: cannot generate transfer_id targeting jianlian
  assert.throws(() => generateTransferId("jianlian"), /ONE_WAY_VALVE_BLOCKED/);

  const transferId = generateTransferId("weavetok");
  assert.match(transferId, /^eco_jl_wt_[0-9a-f]{20}$/);

  // No Gmail dot/+ guessing normalization: strictly LOWER(TRIM(email))
  assert.equal(normalizeEcoEmail("  User.Name+Tag@Example.COM "), "user.name+tag@example.com");

  const emailSha256 = sha256LowerHex(normalizeEcoEmail("User@Example.COM"));
  const frozenAt = 1797420000;
  const expiresAt = frozenAt + 86400;

  const proofMsg = buildSourceFreezeProofMessage({
    transferId,
    sourceSite: ECO_SITE_ID,
    targetSite: "weavetok",
    emailSha256,
    amountCents: 4000,
    frozenAt,
    expiresAt,
  });
  assert.equal(
    proofMsg,
    `v1|freeze|${transferId}|jianlian|weavetok|${emailSha256}|4000|1797420000|1797506400`,
  );

  const proofSig = signEd25519Base64(proofMsg, jlKeys.privateKey);
  assert.match(proofSig, /^[A-Za-z0-9+/]{86}==$/);
  assert.equal(verifyEd25519Base64(proofMsg, proofSig, jlKeys.publicKey), true);
  assert.equal(verifyEd25519Base64(proofMsg.replace("|4000|", "|4001|"), proofSig, jlKeys.publicKey), false);

  // owner_tg_id must be a decimal string, never a number
  assert.equal(isValidOwnerTgId("8269601350"), true);
  assert.equal(isValidOwnerTgId(8269601350), false);
  assert.equal(isValidOwnerTgId(""), false);

  // Anti-phishing OTP text matches Spec 3.5 exact disclosures
  const otpText = buildOtpAntiPhishingText({ amountCents: 4050, targetSite: "naifuair", code: "123456" });
  assert.match(otpText, /¥40\.50/);
  assert.match(otpText, /Jianlian 发卡网/);
  assert.match(otpText, /奶芙云/);
  assert.match(otpText, /123456/);
  assert.match(otpText, /5 分钟内有效/);
  assert.match(otpText, /如非本人操作/);
});

test("Migration, OTP persistence, change-email 72h cooldown, and submit-audit timeout non-self-refund contracts", () => {
  const migration = readText("supabase/migrations/20261216210000_xilu_eco_balance_transfer_out.sql");
  assert.match(migration, /set local lock_timeout = '5s';/);
  assert.match(migration, /set local statement_timeout = '30s';/);
  assert.match(migration, /'eco_transfer_out'/);
  assert.match(migration, /'eco_transfer_refund'/);
  assert.match(migration, /add column if not exists email_changed_at timestamptz/);
  assert.match(migration, /check \(target_site in \('weavetok', 'naifuair'\)\)/);
  assert.match(migration, /check \(amount_cents between 100 and 20000\)/);
  assert.match(migration, /security definer\r?\nset search_path = pg_catalog, public/);
  assert.match(migration, /current_setting\('role', true\)/);
  assert.match(migration, /v_session_role = 'service_role'/);
  assert.match(migration, /revoke all on function public\.create_eco_transfer_out_atomic[\s\S]*from public, anon, authenticated;/);
  assert.match(migration, /revoke all on function public\.finalize_eco_transfer_out_atomic[\s\S]*from public, anon, authenticated;/);
  assert.match(migration, /revoke all on function public\.refund_eco_transfer_out_atomic[\s\S]*from public, anon, authenticated;/);
  // Plan A auto-maturation and admin_adjustment exclusion
  assert.match(migration, /business_type in \('account_recharge', 'promotion', 'refund', 'system', 'eco_transfer_refund'\)/);
  assert.match(migration, /p_fund_source = 'matured_commission'/);

  // change-email persists email_changed_at
  const changeEmail = readText("app/api/account/security/change-email/route.ts");
  assert.match(changeEmail, /email_changed_at:\s*nowIso/);

  // OTP service uses persistent eco_transfer_otps table, never an in-memory Map
  const otpSvc = readText("lib/eco-transfer/otp-service.ts");
  assert.match(otpSvc, /\.from\("eco_transfer_otps"\)/);
  assert.doesNotMatch(otpSvc, /new Map\s*</);
  assert.match(otpSvc, /ECO_OTP_MAX_ATTEMPTS/);
  assert.match(otpSvc, /ECO_OTP_COOLDOWN_SECONDS/);
  assert.match(otpSvc, /ECO_OTP_MAX_PER_HOUR/);

  // Hub client & service: only explicit allowlisted business-rejection 4xx triggers refund; timeout/5xx/non-allowlisted 4xx NEVER self-refunds
  const hubClient = readText("lib/eco-transfer/hub-client.ts");
  assert.match(hubClient, /ECO_HUB_DETERMINISTIC_REJECT_CODES/);
  assert.match(hubClient, /DETERMINISTIC_REJECT_CODE_SET\.has\(code\)/);
  assert.match(hubClient, /kind:\s*"deterministic_reject"/);
  assert.match(hubClient, /kind:\s*"retryable_failure"/);

  const ecoSvc = readText("lib/eco-transfer/service.ts");
  assert.match(ecoSvc, /if \(hubRes\.kind === "deterministic_reject"\)/);
  assert.match(ecoSvc, /handleEcoTransferRetrySubmit/);
  assert.match(ecoSvc, /hub_submitted_at/);

  // Internal finalize & refund routes read bounded 32KB raw bytes, verify loopback source, and check exact /api/internal/eco-transfer/* paths
  const finRoute = readText("app/api/internal/eco-transfer/finalize/route.ts");
  const refRoute = readText("app/api/internal/eco-transfer/refund/route.ts");
  assert.match(finRoute, /readBoundedRawBytes\(request,\s*32 \* 1024\)/);
  assert.match(finRoute, /assertEcoInternalCallbackSource\(request\)/);
  assert.match(finRoute, /ECO_INTERNAL_FINALIZE_PATH/);
  assert.match(refRoute, /readBoundedRawBytes\(request,\s*32 \* 1024\)/);
  assert.match(refRoute, /assertEcoInternalCallbackSource\(request\)/);
  assert.match(refRoute, /ECO_INTERNAL_REFUND_PATH/);
});
