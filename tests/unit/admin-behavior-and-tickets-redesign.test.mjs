import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

test("Admin Behavior page preserves /api/admin/behavior contract and uses Liquid Glass + ECharts visual architecture", () => {
  const page = read("app/admin/behavior/page.tsx");
  const charts = read("components/admin/behavior/BehaviorCharts.tsx");

  // Keeps /api/admin/behavior contract intact
  assert.match(page, /fetch\("\/api\/admin\/behavior\?" \+/);
  // Reuses shared Admin primitives
  assert.match(page, /AdminPageShell/);
  assert.match(page, /GlassCard/);
  assert.match(page, /AdminEmptyState/);
  assert.match(page, /AdminErrorState/);
  assert.match(page, /AdminTableSkeleton/);

  // Compact date presets, collapsible advanced filters, collapsible methodology
  assert.match(page, /DATE_PRESETS/);
  assert.match(page, /更多筛选/);
  assert.match(page, /口径说明/);

  // Visualizations & sortable product table with conversion progress bar
  assert.match(page, /BehaviorTrendChart/);
  assert.match(page, /BehaviorHorizontalBarChart/);
  assert.match(page, /BehaviorFunnelVisual/);
  assert.match(page, /handleProductSort/);
  assert.match(page, /匿名会话路径明细/);

  // ECharts module usage with HTML escaping & reduced-motion support
  assert.match(charts, /from "echarts\/core"/);
  assert.match(charts, /escapeHtml/);
  assert.match(charts, /prefers-reduced-motion/);
});

test("Admin Tickets workbench upgrades to 3-column layout with AdminStatusBadge, order jump links, and quick replies while preserving all features", () => {
  const page = read("app/admin/tickets/page.tsx");
  const panel = read("components/admin/tickets/TicketCustomerContextPanel.tsx");

  // 3-column layout & shared status badge
  assert.match(page, /data-testid="admin-tickets-workbench"/);
  assert.match(page, /xl:grid-cols-\[308px_minmax\(0,1fr\)_296px\]/);
  assert.match(page, /AdminStatusBadge/);
  assert.match(page, /TicketCustomerContextPanel/);

  // Right context panel features: email, order search quick links, history summary, quick reply templates
  assert.match(panel, /\/admin\/orders\?search=/);
  assert.match(panel, /ADMIN_TICKET_QUICK_REPLIES/);
  assert.match(panel, /onInsertQuickReply/);
  assert.match(panel, /AdminStatusBadge/);

  // Preserved critical existing behaviors & security guards
  assert.match(page, /useTicketReceipts\("admin"/);
  assert.match(page, /ChatMessageContextMenu/);
  assert.match(page, /ChatComposerReplyBar/);
  assert.match(page, /ChatMessageReplyBubble/);
  assert.match(page, /isSafeAdminTicketImageSrc/);
  assert.match(page, /referrerPolicy="no-referrer"/);
  assert.match(page, /accept=\{TICKET_ALLOWED_ATTACHMENT_ACCEPT\}/);
  assert.match(page, /\[overflow-wrap:anywhere\]/);
  assert.match(page, /发送回复后工单将显示为/);
  const pasteMatches = page.match(/onPaste=\{handlePasteImages\}/g) ?? [];
  assert.equal(pasteMatches.length, 1);
});
