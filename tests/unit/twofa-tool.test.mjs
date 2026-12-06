import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadPureTypeScript } from "../helpers/load-pure-typescript.mjs";

const file = (path) => readFileSync(join(process.cwd(), path), "utf8");

test("Help Center exposes 实用工具 (/tools) with Liquid Glass 2FA modal, share + close buttons, and RFC 2FA engine", () => {
  const sidebar = file("components/layout/PublicSidebar.tsx");
  const mobileMenu = file("components/layout/MobileMenu.tsx");
  const slidingList = file("components/layout/SidebarSlidingList.tsx");
  const transition = file("lib/motion/storefront-page-transition.ts");
  const toolsPage = file("app/tools/page.tsx");
  const modal = file("components/tools/TwoFactorToolModal.tsx");
  const engine = file("lib/tools/twofa-engine.ts");

  assert.match(sidebar, /label:\s*"实用工具",\s*href:\s*"\/tools"/);
  assert.match(mobileMenu, /label:\s*"实用工具",\s*href:\s*"\/tools"/);
  assert.match(slidingList, /activeKey === "\/tools"/);
  assert.match(transition, /"\/tools"/);

  assert.match(toolsPage, /data-testid="tools-center-page"/);
  assert.match(toolsPage, /data-testid="tools-card-grid"/);
  assert.match(toolsPage, /data-testid=\{`tool-card-\$\{tool\.id\}`\}/);
  assert.match(toolsPage, /TwoFactorToolModal/);

  assert.match(modal, /LiquidGlassCheckoutModal\.module\.css/);
  assert.match(modal, /data-testid="tool-2fa-share-btn"/);
  assert.match(modal, /data-testid="tool-2fa-close-btn"/);
  assert.match(modal, /分享工具/);
  assert.match(modal, /data-testid="checkout-purchase-panel"/);
  assert.match(modal, /QRCodeCanvas/);

  assert.match(engine, /parseGoogleMigrationUri/);
  assert.match(engine, /parseOtpAuthUri/);
  assert.match(engine, /STEAM_CHARS/);
  assert.match(engine, /crypto\?\.subtle/);
});

test("2FA engine matches official RFC 4226 / RFC 6238 vectors, Google migration protobuf, Steam 5-char, and delivery line extraction", async () => {
  // Keep the test compatible with the Node 20 CI contract; the engine is a pure TypeScript module.
  const mod = loadPureTypeScript(new URL("../../lib/tools/twofa-engine.ts", import.meta.url));

  // 1. Official RFC 6238 SHA-1 test vector: secret = ASCII "12345678901234567890" -> Base32 "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
  const rfcSecret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const parsedRfc = mod.parseTwoFaInput(rfcSecret);
  assert.equal(parsedRfc.entries.length, 1);

  const t59 = await mod.generateTwoFaCode(parsedRfc.entries[0], 59 * 1000, { digits: 8, algorithm: "SHA1", period: 30 });
  assert.equal(t59.code, "94287082");

  const t1111111109 = await mod.generateTwoFaCode(parsedRfc.entries[0], 1111111109 * 1000, { digits: 8, algorithm: "SHA1", period: 30 });
  assert.equal(t1111111109.code, "07081804");

  // 2. Official RFC 4226 HOTP counter=0..2 -> 755224, 287082, 359152
  const hotp0 = await mod.generateTwoFaCode(parsedRfc.entries[0], 0, { mode: "hotp", digits: 6, algorithm: "SHA1" }, 0);
  const hotp1 = await mod.generateTwoFaCode(parsedRfc.entries[0], 0, { mode: "hotp", digits: 6, algorithm: "SHA1" }, 1);
  const hotp2 = await mod.generateTwoFaCode(parsedRfc.entries[0], 0, { mode: "hotp", digits: 6, algorithm: "SHA1" }, 2);
  assert.equal(hotp0.code, "755224");
  assert.equal(hotp1.code, "287082");
  assert.equal(hotp2.code, "359152");

  // 3. otpauth:// URI parsing (SHA256, 8 digits, period 60)
  const uriRes = mod.parseTwoFaInput(
    "otpauth://totp/GitHub:alice@example.com?secret=JBSW%20Y3DP%20EHPK%203PXP&issuer=GitHub&algorithm=SHA256&digits=8&period=60"
  );
  assert.equal(uriRes.entries.length, 1);
  assert.equal(uriRes.entries[0].issuer, "GitHub");
  assert.equal(uriRes.entries[0].label, "alice@example.com");
  assert.equal(uriRes.entries[0].algorithm, "SHA256");
  assert.equal(uriRes.entries[0].digits, 8);
  assert.equal(uriRes.entries[0].period, 60);

  // 4. Delivery line extraction + multi-line batch
  const batchRes = mod.parseTwoFaInput([
    "alice@gmail.com----Pass1234----aux@mail.com----JBSWY3DPEHPK3PXP",
    "2FA: MZXW 6YTB OI4G C3TE",
  ].join("\n"));
  assert.equal(batchRes.entries.length, 2);
  assert.equal(batchRes.entries[0].secret, "JBSWY3DPEHPK3PXP");
  assert.equal(batchRes.entries[0].label, "alice@gmail.com");
  assert.equal(batchRes.entries[1].secret, "MZXW6YTBOI4GC3TE");

  // 5. Steam 5-char token
  const steamRes = await mod.generateTwoFaCode(batchRes.entries[0], 1700000000 * 1000, { mode: "steam" });
  assert.equal(steamRes.code.length, 5);
  assert.match(steamRes.code, /^[23456789BCDFGHJKMNPQRTVWXY]{5}$/);

  // 6. Google Authenticator otpauth-migration:// protobuf payload
  // Construct minimal protobuf: field 1 (OtpParameters) containing field 1 secret="Hello!" (6 bytes), field 2 name="alice", field 3 issuer="Acme", field 4 alg=1, field 5 digits=1, field 6 type=2
  const secretBytes = Buffer.from("Hello!");
  const nameBytes = Buffer.from("alice");
  const issuerBytes = Buffer.from("Acme");
  const inner = Buffer.concat([
    Buffer.from([0x0a, secretBytes.length]), secretBytes,
    Buffer.from([0x12, nameBytes.length]), nameBytes,
    Buffer.from([0x1a, issuerBytes.length]), issuerBytes,
    Buffer.from([0x20, 0x01, 0x28, 0x01, 0x30, 0x02]),
  ]);
  const payload = Buffer.concat([Buffer.from([0x0a, inner.length]), inner]);
  const migUri = `otpauth-migration://offline?data=${encodeURIComponent(payload.toString("base64"))}`;
  const migRes = mod.parseTwoFaInput(migUri);
  assert.equal(migRes.entries.length, 1);
  assert.equal(migRes.entries[0].sourceKind, "google-migration");
  assert.equal(migRes.entries[0].label, "alice");
  assert.equal(migRes.entries[0].issuer, "Acme");
  assert.equal(migRes.entries[0].secret, "JBSWY3DPEE");
});
