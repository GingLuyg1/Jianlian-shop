import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as policy from "../../lib/risk/customer-trust-policy.mjs";

const source = readFileSync(new URL("../../lib/risk/customer-trust-service.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

const userId = "00000000-0000-4000-8000-000000000001";
const otherId = "00000000-0000-4000-8000-000000000002";
const adminId = "00000000-0000-4000-8000-000000000003";
const newPolicy = {
  userId,
  adminId,
  adminEmail: null,
  bypassNewAccountRisk: true,
  blockFiatOrder: false,
  blockFiatRecharge: false,
  customSingleLimitCny: null,
};

function fixture(initial = null, { readError = null, onWrite = () => {} } = {}) {
  let row = initial;
  let writes = 0;
  const fake = {
    from(table) {
      assert.equal(table, "site_settings");
      let op = "read";
      let payload;
      const filters = new Map();
      const query = {
        select: () => query,
        eq(column, value) {
          filters.set(column, value);
          return query;
        },
        insert(input) {
          op = "insert";
          payload = input;
          return query;
        },
        update(input) {
          op = "update";
          payload = input;
          return query;
        },
        async maybeSingle() {
          if (op === "read") {
            assert.equal(filters.get("setting_key"), policy.USER_PAYMENT_RISK_OVERRIDES_SETTING_KEY);
            return { data: row, error: readError };
          }
          writes++;
          row = onWrite(row) ?? row;
          if (op === "insert" && row) return { data: null, error: { code: "23505" } };
          if (op === "update") {
            assert.equal(filters.get("setting_key"), policy.USER_PAYMENT_RISK_OVERRIDES_SETTING_KEY);
            if (!row || filters.get("updated_at") !== row.updated_at) return { data: null, error: null };
          }
          if (payload.setting_type !== "json") return { data: null, error: { code: "23502" } };
          row = payload;
          return { data: { setting_key: payload.setting_key }, error: null };
        },
      };
      return query;
    },
  };
  const exports = {};
  new Function("require", "exports", outputText)((name) => {
    if (name === "server-only") return {};
    if (name === "@/lib/admin/guest-email") return { isSyntheticGuestEmail: () => false };
    if (name === "@/lib/supabase/service-role") return { getSupabaseServiceRoleClient: () => fake };
    if (name === "@/lib/risk/customer-trust-policy.mjs") return policy;
    throw new Error(`Unexpected import: ${name}`);
  }, exports);
  return {
    save: (input = newPolicy) => exports.saveUserPaymentRiskOverride(fake, input),
    read: (id) => exports.loadUserPaymentRiskOverride(fake, id),
    get row() { return row; },
    get writes() { return writes; },
  };
}

test("first payment risk save creates a private JSON setting and immediately reads back", async () => {
  const f = fixture();
  assert.equal(await f.read(userId), null);
  assert.equal((await f.save()).ok, true);
  assert.equal(f.row.setting_type, "json");
  assert.equal(f.row.setting_group, "security");
  assert.equal(f.row.is_public, false);
  assert.equal(f.row.updated_by, adminId);
  assert.equal((await f.read(userId)).bypassNewAccountRisk, true);
});

test("update and restore default preserve another user's policy", async () => {
  const otherPolicy = { blockFiatOrder: true, note: "existing" };
  const f = fixture({ updated_at: "2026-12-10T00:00:00Z", setting_value: { users: { [otherId]: otherPolicy } } });
  await f.read(userId);
  assert.equal((await f.save()).ok, true);
  assert.equal((await f.read(userId)).bypassNewAccountRisk, true);
  assert.deepEqual(f.row.setting_value.users[otherId], otherPolicy);
  assert.equal((await f.save({ ...newPolicy, bypassNewAccountRisk: false })).ok, true);
  assert.equal(await f.read(userId), null);
  assert.deepEqual(f.row.setting_value.users, { [otherId]: otherPolicy });
});

test("read failure does not attempt a write or reveal database details", async () => {
  const f = fixture(null, { readError: { code: "42501", message: "internal error detail" } });
  const result = await f.save();
  assert.equal(result.ok, false);
  assert.doesNotMatch(result.error, /internal error detail/);
  assert.equal(f.writes, 0);
});

test("concurrent creation and update retain the other writer's settings", async () => {
  const initial = { updated_at: "2026-12-10T00:00:00Z", setting_value: { users: {} } };
  const concurrent = { updated_at: "2026-12-10T00:00:01Z", setting_value: { users: { [otherId]: { blockFiatRecharge: true } } } };
  for (const row of [null, initial]) {
    const f = fixture(row, { onWrite: () => concurrent });
    const result = await f.save();
    assert.equal(result.ok, false);
    assert.match(result.error, /其他操作更新/);
    assert.deepEqual(f.row, concurrent);
  }
});
