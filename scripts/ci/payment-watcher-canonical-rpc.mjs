#!/usr/bin/env node
// Emit the latest REAL repository function definitions into a local CI psql pipe.
// There are no copied payment function bodies in this fixture.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const migrationDir = "supabase/migrations";
const fixture = readFileSync("scripts/ci/payment-watcher-minimal-schema.sql", "utf8");
const files = ["supabase/schema.sql", ...readdirSync(migrationDir)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => path.join(migrationDir, name))];

function latestDefinition(name, argumentsPattern = "\\(") {
  if (name === "is_admin") argumentsPattern = "\\(\\s*user_id\\s+uuid\\s*\\)";
  const pattern = new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${name}\\s*${argumentsPattern}`, "ig");
  let latest = null;
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(pattern)) {
      const body = /\bas\s+(\$(?:[a-z_][a-z_0-9]*)?\$)/i.exec(source.slice(match.index));
      assert.ok(body && !source.slice(match.index, match.index + body.index).includes(";"), "Missing dollar-quoted function body");
      const delimiter = body[1];
      const end = source.indexOf(delimiter, match.index + body.index + body[0].length);
      assert.ok(end > match.index && source[end + delimiter.length] === ";", `Unterminated canonical function ${name} in ${file}`);
      latest = { file, sql: source.slice(match.index, end + delimiter.length + 1) };
    }
  }
  assert.ok(latest, `Missing canonical function: ${name}`);
  return latest;
}

const definitions = new Map([
  ["is_admin", latestDefinition("is_admin")],
  ["credit_account_recharge_balance_compat", latestDefinition("credit_account_recharge_balance",
    "\\([^)]*p_currency\\s+text\\s+default\\s+'CNY'(?:::text)?\\s*\\)")],
  ["credit_account_recharge_balance", latestDefinition("credit_account_recharge_balance",
    "\\([^)]*p_paid_at\\s+(?:timestamptz|timestamp with time zone)[^)]*\\)")],
  ["complete_account_recharge_trusted_paid_at", latestDefinition("complete_account_recharge",
    "\\([^)]*p_paid_at\\s+(?:timestamptz|timestamp with time zone)[^)]*\\)")],
  ["complete_account_recharge_compat", latestDefinition("complete_account_recharge",
    "\\([^)]*p_currency\\s+text\\s+default\\s+'CNY'(?:::text)?\\s*\\)")],
  ["complete_payment_session", latestDefinition("complete_payment_session")],
]);
const expected = {
  is_admin: "20260715_admin_users_super_admin_model.sql",
  credit_account_recharge_balance_compat: "20260916170000_account_recharge_completed_at_forward_repair.sql",
  credit_account_recharge_balance: "20261008103916_paid_before_expiry_expired_state_completion.sql",
  complete_account_recharge_trusted_paid_at: "20261008103916_paid_before_expiry_expired_state_completion.sql",
  complete_account_recharge_compat: "20261008103916_paid_before_expiry_expired_state_completion.sql",
  complete_payment_session: "20261008103916_paid_before_expiry_expired_state_completion.sql",
};
for (const [name, entry] of definitions) {
  assert.equal(path.basename(entry.file), expected[name], `Canonical ${name} source changed: re-audit fixture dependencies`);
}

const combined = [...definitions.values()].map((entry) => entry.sql).join("\n");
const required = [
  "for update",
  "from public.balance_transactions",
  "insert into public.balance_transactions",
  "update public.profiles",
  "update public.account_recharges",
  "update public.payment_sessions",
  "completed_at = coalesce(completed_at, now())",
  "public.credit_account_recharge_balance",
];
for (const phrase of required) {
  assert.ok(combined.toLowerCase().includes(phrase), `Canonical lock/credit invariant missing: ${phrase}`);
}

// If a canonical RPC starts referencing a new relation, fail closed instead
// of silently testing an older/minimalized dependency graph.
const referenced = new Set();
for (const match of combined.matchAll(/\b(?:from|join|update|into)\s+public\.([a-z_][a-z_0-9]*)/gi)) {
  referenced.add(match[1].toLowerCase());
}
for (const name of referenced) {
  if (["is_admin", "credit_account_recharge_balance", "complete_account_recharge",
    "complete_payment_session", "complete_order_payment"].includes(name)) continue;
  assert.match(fixture, new RegExp(`create\\s+table\\s+public\\.${name}\\s*\\(`, "i"),
    `Canonical RPC relation absent from CI schema: ${name}`);
}

const hash = createHash("sha256").update(combined).digest("hex");
process.stderr.write(`PAYMENT_RPC_SOURCE_FILES=${[...new Set([...definitions.values()].slice(1).map((entry) => entry.file))].join(",")}\n`);
process.stderr.write(`RPC_FIXTURE_DRIFT_GUARD=canonical_source_dynamic_extract,source_sha256:${hash}\n`);
process.stdout.write(`${combined}\n`);
