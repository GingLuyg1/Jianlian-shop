import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();

function read(relPath) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

test("Admin API applications tab preserves rejected/revoked/approved history with status filters", () => {
  const page = read("app/admin/agents/page.tsx");
  const route = read("app/api/admin/agents/route.ts");

  assert.doesNotMatch(
    page,
    /const pendingOnly = applications\.filter\(\(a\) => a\.status === "pending"\)/,
    "Applications tab must not discard rejected/revoked/approved applications"
  );
  assert.match(page, /useState<ApplicationStatusFilter>\("all"\)/);
  assert.match(page, /data-testid=\{`agent-app-filter-\$\{item\.key\}`\}/);
  assert.match(page, /key: "rejected", label: "已拒绝"/);
  assert.match(page, /key: "revoked", label: "已移除"/);
  assert.match(page, /app\.status === "rejected"/);
  assert.match(page, /审：\{app\.reviewedAt\}/);
  assert.match(page, /重新通过/);

  // Backend keeps rejected records in agent_applications and records targetLabel in audit log
  assert.match(route, /status:\s*"rejected"/);
  assert.match(route, /action:\s*"reject_agent_application"[\s\S]*?targetLabel:/);
});
