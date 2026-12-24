import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function file(path) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

test("privacy list is SuperAdmin-only with validated database pagination and filters", () => {
  const route = file("app/api/admin/privacy-requests/route.ts");
  const listRoute = route.split("export async function PATCH")[0];
  assert.match(listRoute, /requireApiSuperAdmin/);
  assert.match(listRoute, /\.from\("privacy_requests"\)/);
  assert.match(listRoute, /\{ count: "exact" \}/);
  assert.match(listRoute, /query\.range\(from, to\)/);
  assert.match(listRoute, /Math\.min\(100,/);
  assert.match(listRoute, /PRIVACY_STATUSES\.has/);
  assert.match(listRoute, /PRIVACY_TYPES\.has/);
  assert.match(listRoute, /PRIVACY_SORTS\.has/);
  assert.match(listRoute, /\.eq\("status", status\)/);
  assert.match(listRoute, /\.eq\("request_type", type\)/);
  assert.match(listRoute, /\.gte\("created_at", startAt\)/);
  assert.match(listRoute, /\.lte\("created_at", endAt\)/);
  assert.match(listRoute, /request_no\.ilike/);
  for (const parameter of ["search", "status", "type", "startAt", "endAt", "sort", "page", "pageSize"]) {
    assert.ok(listRoute.includes('searchParams.get("' + parameter + '")'));
  }
  assert.doesNotMatch(listRoute, /\.limit\((?:5000|10000)\)/);
  assert.doesNotMatch(listRoute, /\.filter\(|\.slice\(/);
});

test("privacy list UI uses shareable URL state and exposes only read navigation", () => {
  const page = file("app/admin/privacy-requests/page.tsx");
  for (const component of ["AdminPageShell", "AdminEmptyState", "AdminErrorState", "AdminTableSkeleton"]) {
    assert.match(page, new RegExp(component));
  }
  assert.match(page, /useSearchParams/);
  assert.match(page, /router\.replace/);
  assert.match(page, /setPage\(positivePage\(params\.get\("page"\)\)\)/);
  for (const parameter of ["search", "status", "type", "startAt", "endAt"]) {
    assert.ok(page.includes('next.set("' + parameter + '",'));
  }
  assert.match(page, /pageSize: String\(PAGE_SIZE\)/);
  assert.match(page, /\/admin\/privacy-requests\//);
  assert.doesNotMatch(page, /method:\s*"(?:POST|PATCH|DELETE)"|submitAction|complete_anonymize|window\.confirm/);
  assert.doesNotMatch(page, />批准<|>拒绝<|>取消<|>完成匿名化<|>生成导出<|>下载导出</);
});

test("privacy detail validates UUID and strictly scopes bounded timeline and audit reads", () => {
  const route = file("app/api/admin/privacy-requests/[requestId]/route.ts");
  assert.match(route, /requireApiSuperAdmin/);
  assert.match(route, /if \(!isUuid\(requestId\)\)/);
  assert.match(route, /status: 400/);
  assert.match(route, /\.eq\("id", requestId\)/);
  assert.match(route, /\.from\("privacy_request_events"\)/);
  assert.match(route, /\.eq\("request_id", requestId\)/);
  assert.match(route, /\.from\("admin_audit_logs"\)/);
  assert.match(route, /\.eq\("target_id", requestId\)/);
  assert.match(route, /\.eq\("target_type", "privacy_request"\)/);
  assert.match(route, /\.eq\("module", "privacy"\)/);
  assert.match(route, /\.limit\(50\)/);
  assert.doesNotMatch(route, /before_summary|after_summary|metadata|error_message/);
});

test("privacy list renders inline detail drawer without state-changing UI and minimizes PII", () => {
  const page = file("app/admin/privacy-requests/page.tsx");
  const route = file("app/api/admin/privacy-requests/[requestId]/route.ts");
  assert.match(page, /\/admin\/users\//);
  assert.match(page, /fetch\("\/api\/admin\/privacy-requests\/" \+ encodeURIComponent\(requestId\), \{ cache: "no-store" \}\)/);
  assert.match(page, /隐私请求详情/);
  assert.doesNotMatch(page, /method:\s*"(?:POST|PATCH|DELETE)"|submitAction|complete_anonymize|window\.confirm/);
  for (const sensitive of ["password_hash", "access_token", "refresh_token", "raw_session", "mfa_secret", "authorization", "cookie", "service_role"]) {
    assert.doesNotMatch(route + page, new RegExp(sensitive, "i"));
  }
});

test("privacy detail keeps separate 50-row event and strict audit limits", () => {
  const route = file("app/api/admin/privacy-requests/[requestId]/route.ts");
  assert.equal(route.match(/\.limit\(50\)/g)?.length, 2);
  assert.match(route, /\.from\("privacy_request_events"\)[\s\S]*?\.eq\("request_id", requestId\)[\s\S]*?\.limit\(50\)/);
  assert.match(route, /\.from\("admin_audit_logs"\)[\s\S]*?\.eq\("target_id", requestId\)[\s\S]*?\.eq\("target_type", "privacy_request"\)[\s\S]*?\.eq\("module", "privacy"\)[\s\S]*?\.limit\(50\)/);
});

test("retained privacy write API validates UUID and summarizes unknown failures", () => {
  const route = file("app/api/admin/privacy-requests/route.ts");
  assert.match(route, /if \(!isUuid\(requestId\)\)/);
  assert.match(route, /return "隐私请求处理失败，请稍后重试。"/);
  assert.match(route, /super_admin_anonymize_user_account/);
});
