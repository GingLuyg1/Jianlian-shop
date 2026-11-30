import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

import {
  ADMIN_USER_PROFILE_CORE_SELECT,
  ADMIN_USER_PROFILE_EXTENDED_SELECT,
  ADMIN_USER_PROFILE_LEGACY_SELECT,
  classifyAdminUserProfileSchemaError,
  parseAdminUserManagementCompatibility,
} from "../../lib/admin/user-management-compatibility.mjs";

test("admin list displays stored guest contact and keeps authorization roles and paging intact", async () => {
  const guests = [
    { id: "guest-one", email: "guest_0000000000000001@guest.jianlian.shop" },
    { id: "guest-two", email: "guest_0000000000000002@guest.jianlian.shop" },
    { id: "guest-three", email: "guest_0000000000000003@guest.jianlian.shop" },
    { id: "guest-four", email: "guest_0000000000000004@guest.jianlian.shop" },
  ];
  const rows = [
    ...guests.map((guest) => ({ role: "user", ...guest })),
    { id: "regular", email: "regular@example.test", role: "user" },
    { id: "admin", email: "admin@example.test", role: "admin" },
  ];
  const called = [];
  let allowed = false;
  const query = {
    select: () => query,
    order: () => query,
    range: async () => ({ data: rows, count: 19, error: null }),
  };
  const service = {
    from: (table) => { assert.equal(table, "profiles"); return query; },
    rpc: async () => ({ data: { schemaReady: true, blockerCount: 0 }, error: null }),
    auth: { admin: { getUserById: async (id) => {
      called.push(id);
      if (id === "guest-two") throw new Error("fixture unavailable");
      const row = rows.find((user) => user.id === id);
      return { data: { user: { ...row, user_metadata: {
        is_guest: id !== "guest-three",
        contact_email: id === "guest-four" ? row.email : "buyer@example.test",
      } } }, error: null };
    } } },
  };
  const deps = {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/admin/api-auth": { requireApiSuperAdmin: async () => allowed
      ? { ok: true, supabase: service }
      : { ok: false, response: new Response(null, { status: 403 }) } },
    "@/lib/admin/user-management-compatibility.mjs": {
      ADMIN_USER_PROFILE_EXTENDED_SELECT,
      parseAdminUserManagementCompatibility,
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => service },
    "@/lib/security/postgrest-sanitize": { sanitizePostgrestFilterTerm: (value) => value },
  };
  const source = readFileSync(new URL("../../app/api/admin/users/route.ts", import.meta.url), "utf8");
  const runtime = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const handlers = {};
  new Function("require", "exports", runtime)((name) => {
    assert.ok(Object.hasOwn(deps, name), name);
    return deps[name];
  }, handlers);
  const request = new Request("https://admin.example.test/api/admin/users");
  assert.equal((await handlers.GET(request)).status, 403);
  assert.deepEqual(called, []);
  allowed = true;
  const response = await handlers.GET(request);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.count, 19);
  assert.deepEqual(called, guests.map((guest) => guest.id));
  assert.deepEqual(data.users.map(({ email, isGuest, role }) => [email, isGuest, role]), [
    ["buyer@example.test", true, "user"],
    [null, true, "user"],
    [null, true, "user"],
    [null, true, "user"],
    ["regular@example.test", undefined, "user"],
    ["admin@example.test", undefined, "admin"],
  ]);
});

test("optional profile identity columns do not make user management schema unready", () => {
  assert.equal(classifyAdminUserProfileSchemaError({
    code: "42703",
    message: "column profiles.display_name does not exist",
  }), "optional_identity_missing");
  assert.equal(classifyAdminUserProfileSchemaError({
    code: "PGRST204",
    message: "Could not find the 'nickname' column of 'profiles' in the schema cache",
  }), "optional_identity_missing");
  assert.match(ADMIN_USER_PROFILE_EXTENDED_SELECT, /display_name/);
  assert.doesNotMatch(ADMIN_USER_PROFILE_CORE_SELECT, /display_name|full_name|nickname|,name,/);
  assert.match(ADMIN_USER_PROFILE_CORE_SELECT, /account_status/);
});

test("missing required user-management columns remain schema blockers", () => {
  for (const column of ["account_status", "risk_status", "status_reason", "risk_reason", "last_login_at"]) {
    assert.equal(classifyAdminUserProfileSchemaError({ code: "42703", message: `column profiles.${column} does not exist` }), "required_management_missing");
  }
  assert.doesNotMatch(ADMIN_USER_PROFILE_LEGACY_SELECT, /account_status|risk_status|last_login_at/);
});

test("unclassified database failures are not mislabeled as a missing migration", () => {
  assert.equal(classifyAdminUserProfileSchemaError({ code: "08006", message: "connection failed" }), "unknown");
  assert.equal(classifyAdminUserProfileSchemaError({ code: "PGRST500", message: "schema cache unavailable" }), "unknown");
});

test("compatibility status is ready only with an explicit zero-blocker result", () => {
  assert.deepEqual(parseAdminUserManagementCompatibility({ schemaReady: true, blockerCount: 0 }, null), {
    schemaReady: true,
    error: null,
  });
  assert.equal(parseAdminUserManagementCompatibility({ schemaReady: false, blockerCount: 1 }, null).schemaReady, false);
  assert.equal(parseAdminUserManagementCompatibility({ schemaReady: true, blockerCount: 1 }, null).schemaReady, false);
  assert.equal(parseAdminUserManagementCompatibility(null, { code: "PGRST202" }).schemaReady, false);
});
