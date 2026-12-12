import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(file, imports = {}) {
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const result = {};
  Function("require", "exports", code)((id) => {
    assert.ok(Object.hasOwn(imports, id), id);
    return imports[id];
  }, result);
  return result;
}

async function snapshot(role, broken = false) {
  const tables = [];
  const db = { from(table) {
    tables.push(table);
    const q = {
      select: () => q, not: () => q, in: () => q, eq: () => q, order: () => q,
      range: () => table,
      then: (ok) => ok({ error: broken && table === "order_payments", count: 2 }),
    };
    return q;
  } };
  const { GET } = load("app/api/admin/notifications/attention/route.ts", {
    "next/server": { NextResponse: { json: (body) => JSON.parse(JSON.stringify(body)) } },
    "@/lib/admin/api-auth": { requireApiAdmin: () => role ? { ok: true, adminAuthorization: { admin_level: role, status: "active" } } : { ok: false, response: 403 } },
    "@/lib/admin/attention-counts": load("lib/admin/attention-counts.ts"),
    "@/lib/refunds/refund-utils": { REFUND_ACTIVE_STATUSES: ["requested"] },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => db },
    "@/lib/supabase/paginated-select": { selectAllPaginated: async (query) => query(0, 999) === "products"
      ? { rows: [{ id: "a", has_skus: true, stock: 90 }, { stock: 0 }, { stock: 6 }] }
      : { rows: [{ product_id: "a", stock: 3 }, { product_id: "a", stock: 2 }], truncated: broken } },
    "@/lib/tickets/server": { getAdminTicketCountsFast: async (options) => {
      assert.equal(options.readOnly, true);
      if (broken) throw Error();
      return { processing: 3 };
    } },
  });
  return [await GET(), tables];
}

test("authorization precedes counts and hides restricted refund queries", async () => {
  assert.deepEqual(await snapshot(null), [403, []]);
  const [result, tables] = await snapshot("admin");
  assert.ok(!("refunds" in result) && !tables.includes("refund_requests"));
  assert.deepEqual([result.payments, result.low, result.empty, result.tickets], [4, 1, 1, 3]);
});

test("incomplete and failed queries never become healthy zero counts", async () => {
  const [result] = await snapshot("super_admin", true);
  assert.deepEqual([result.payments, result.low, result.empty, result.tickets, result.refunds], [null, null, null, null, 2]);
});
