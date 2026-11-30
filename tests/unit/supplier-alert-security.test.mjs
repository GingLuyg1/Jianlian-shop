import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

test("supplier alerts require a validated server-only recipient without a personal fallback", () => {
  const recipient = read("lib/providers/core/supplier-alert-recipient.ts");
  const balance = read("lib/providers/core/supplier-balance-alert.ts");
  const bitrefill = read("lib/providers/bitrefill/cost-sync-service.ts");
  const envExample = read(".env.example");
  const combined = `${recipient}\n${balance}\n${bitrefill}`;

  assert.match(recipient, /env\.SUPPLIER_BALANCE_ALERT_EMAIL/);
  assert.match(recipient, /EMAIL_PATTERN\.test\(value\)/);
  assert.doesNotMatch(combined, /Gac000189|gmail\.com/i);
  assert.match(balance, /resolveSupplierAlertRecipient\(\)/);
  assert.match(bitrefill, /resolveSupplierAlertRecipient\(\)/);
  assert.match(envExample, /^SUPPLIER_BALANCE_ALERT_EMAIL=/m);
  assert.doesNotMatch(envExample, /NEXT_PUBLIC_SUPPLIER_BALANCE_ALERT_EMAIL/);
});

test("supplier alert HTML and text sanitize upstream-controlled fields", () => {
  const balance = read("lib/providers/core/supplier-balance-alert.ts");
  assert.match(balance, /escapeHtml\(supplierName\)/);
  assert.match(balance, /escapeHtml\(safeLine\(input\.reason\)\)/);
  assert.match(balance, /function safeLine/);
  assert.match(balance, /function escapeHtml/);
});

test("Bitrefill availability notifications are transition-only and report actual send status", () => {
  const service = read("lib/providers/bitrefill/cost-sync-service.ts");
  assert.match(service, /notifyBitrefillAvailabilityTransitions/);
  assert.match(service, /action: "unlisted"/);
  assert.match(service, /action: "relisted"/);
  assert.match(service, /return result\.status === "sent"/);
  assert.match(service, /supplier_auto_unlisted_by/);
});
