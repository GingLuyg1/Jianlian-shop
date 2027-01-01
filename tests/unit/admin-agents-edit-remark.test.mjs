import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();

function read(relPath) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

test("agent_applications admin_remark migration is transactional and forward-only", () => {
  const sql = read("supabase/migrations/20270101204500_agent_applications_admin_remark.sql");
  assert.match(sql, /\bbegin;/i);
  assert.match(sql, /set local lock_timeout\s*=\s*'5s'/i);
  assert.match(sql, /set local statement_timeout\s*=\s*'30s'/i);
  assert.match(
    sql,
    /alter table if exists public\.agent_applications[\s\S]*add column if not exists admin_remark text;/i,
  );
  assert.match(sql, /\bcommit;/i);
});

test("admin agents API supports update_application and update_whitelist with super_admin guard and graceful fallback", () => {
  const route = read("app/api/admin/agents/route.ts");
  assert.match(route, /function isMissingAdminRemarkColumnError\(/);
  assert.match(route, /adminRemarkSupported/);
  assert.match(route, /action === "update_application"/);
  assert.match(route, /action === "update_whitelist"/);
  assert.match(route, /ADMIN_REMARK_COLUMN_MISSING/);
  assert.match(route, /action:\s*"update_agent_application"/);
  assert.match(route, /action:\s*"update_agent_ip_whitelist"/);
  assert.match(route, /getServerSuperAdminContext\(\)/);
  assert.match(route, /enforceAdminWriteGuard\(/);

  const labels = read("lib/admin/display-labels.ts");
  assert.match(labels, /update_agent_application:\s*'编辑代理商户与内部备注'/);
  assert.match(labels, /update_agent_ip_whitelist:\s*'修改代理 IP 白名单备注'/);
});

test("admin agents page exposes edit/remark actions on 3 tabs, remark search, and submit guards", () => {
  const page = read("app/admin/agents/page.tsx");
  assert.match(page, /adminRemark\?: string;/);
  assert.match(page, /openEditApplication\(app\)/);
  assert.match(page, /openEditWhitelist\(wl\)/);
  assert.match(page, /编辑备注/);
  assert.match(page, /搜索商户名称、邮箱、场景或备注/);
  assert.match(page, /a\.adminRemark && a\.adminRemark\.toLowerCase\(\)\.includes\(q\)/);
  assert.match(page, /备注：\{app\.adminRemark\}/);
  assert.match(page, /savingAppEdit/);
  assert.match(page, /savingWlEdit/);
  assert.match(page, /管理员内部备注（仅后台可见）/);
  assert.match(page, /!adminRemarkSupported/);
});

test("non-admin agent/merchant API routes do not expose admin_remark", () => {
  const candidates = [
    "lib/auth/agent-v1-auth.ts",
    "app/api/agent/application/route.ts",
    "app/api/v1/user/assets/route.ts",
    "app/api/v1/orders/route.ts",
  ];
  for (const rel of candidates) {
    const full = path.join(root, rel);
    if (fs.existsSync(full)) {
      const content = fs.readFileSync(full, "utf8");
      assert.doesNotMatch(content, /admin_remark|adminRemark/, `${rel} must not leak admin_remark`);
    }
  }
});
