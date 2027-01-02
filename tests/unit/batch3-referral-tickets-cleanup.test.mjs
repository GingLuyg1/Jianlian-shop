import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel) => existsSync(path.join(ROOT, rel));

test("A3 Migration satisfies transactional, timeout, preflight, postcheck, canonical lock order, delta clawback, offset tracking & least-privilege ACLs", () => {
  const sql = read("supabase/migrations/20261224160000_batch3_referral_complete_closure.sql");
  assert.match(sql, /\bbegin;/i);
  assert.match(sql, /\bcommit;/i);
  assert.match(sql, /set local lock_timeout = '5s'/i);
  assert.match(sql, /set local statement_timeout = '30s'/i);
  assert.match(sql, /BATCH3_PREFLIGHT_MISSING_TABLE/);
  assert.match(sql, /BATCH3_POSTCHECK_ACL_FAILED/);
  assert.match(sql, /add column if not exists clawback_settled_amount numeric\(12, 2\) not null default 0/i);
  assert.match(sql, /add column if not exists offset_deducted_amount numeric\(12, 2\) not null default 0/i);
  assert.match(sql, /create or replace function public\.get_promotion_runtime_settings\(\)/i);
  assert.match(sql, /create or replace function public\.mature_my_referral_commissions\(\)/i);
  assert.match(sql, /v_enabled_json \? 'value'/);
  assert.match(sql, /clawback_status in \('none', 'pending_review', 'resolved', 'waived'\)/);
  assert.match(sql, /PROMOTION_CLAWBACK_PENDING/);
  assert.match(sql, /REFERRAL_MATURE_SERVICE_ROLE_REQUIRED/);
  assert.match(sql, /REFERRAL_ADMIN_SERVICE_ROLE_REQUIRED/);
  assert.match(sql, /v_synced_commission := public\.sync_referral_commission_for_order\(v_order\.id, null\)/);
  assert.match(sql, /revoke all on function public\.sync_referral_commission_for_recharge\(uuid, numeric\) from public, anon, authenticated/i);
  assert.match(sql, /revoke all on function public\.mature_due_referral_commissions_batch\(integer\) from public, anon, authenticated/i);
  assert.match(sql, /revoke all on function public\.admin_update_referral_risk_and_recalc\(uuid, text, text, boolean\) from public, anon, authenticated/i);
  assert.match(sql, /revoke all on function public\.admin_resolve_referral_clawback\(uuid, text, uuid, text\) from public, anon, authenticated/i);
});

test("A3 TypeScript referral services, APIs, promotion UI, internal worker, and admin referrals management are wired dynamically", () => {
  const service = read("lib/promotion/referral-commission-service.ts");
  assert.doesNotMatch(service, /commissionRate = PROMOTION_COMMISSION_RATE/);
  assert.doesNotMatch(service, /commissionRate = PROMOTION_RECHARGE_COMMISSION_RATE/);

  const refApi = read("app/api/referrals/route.ts");
  assert.doesNotMatch(refApi, /cachedPromoSettings/);
  assert.match(refApi, /rechargeCommissionRate:\s*effectiveCommissionRate/);

  const transferApi = read("app/api/referrals/transfer-to-balance/route.ts");
  assert.match(transferApi, /PROMOTION_CLAWBACK_PENDING/);
  assert.match(transferApi, /PROMOTION_DISABLED/);
  assert.match(transferApi, /minAmount\.toFixed\(2\)/);

  const promoPage = read("app/promotion/page.tsx");
  assert.match(promoPage, /const rateLabel =/);
  assert.doesNotMatch(promoPage, /均返 3%/);
  assert.doesNotMatch(promoPage, /商品返佣 3%/);

  const matureRoute = read("app/api/internal/referrals/mature/route.ts");
  assert.match(matureRoute, /verifyInternalSecret/);
  assert.match(matureRoute, /checkRateLimit\(\s*"internal_task_ip"/);
  assert.match(matureRoute, /mature_due_referral_commissions_batch/);

  const matureSvc = read("ops/systemd/jianlian-referral-commission-mature.service");
  assert.match(matureSvc, /\/api\/internal\/referrals\/mature/);
  assert.match(matureSvc, /curl[\s\S]*-K\s+-/);
  assert.doesNotMatch(matureSvc, /-H\s+"X-Internal-Job-Secret/);

  const tgSvc = read("ops/systemd/jianlian-telegram-scheduled.service");
  assert.match(tgSvc, /INTERNAL_JOB_SECRET/);
  assert.match(tgSvc, /Authorization: Bearer/);

  const dcSvc = read("ops/systemd/jianlian-data-consistency.service");
  assert.match(dcSvc, /DATA_CONSISTENCY_SCAN_SECRET/);
  assert.match(dcSvc, /Authorization: Bearer/);

  const adminListApi = read("app/api/admin/referrals/route.ts");
  assert.match(adminListApi, /pendingClawbacks/);
  assert.match(adminListApi, /if \(commissionsRes\.error \|\| allStatsRes\.error/);

  for (const rel of [
    "app/api/admin/referrals/[referralId]/risk/route.ts",
    "app/api/admin/referrals/mature/route.ts",
    "app/api/admin/referrals/commissions/[commissionId]/resolve/route.ts",
  ]) {
    const src = read(rel);
    assert.match(src, /requireApiSuperAdmin/, `${rel} must require super_admin`);
    assert.match(src, /writeAdminAuditLog/, `${rel} must write audit log`);
  }
  assert.match(read("app/admin/referrals/page.tsx"), /data\?\.pendingClawbacks/);
  assert.match(read("components/admin/admin-navigation.ts"), /href:\s*"\/admin\/referrals"/);
});

test("A4 ticket hardening: email queue on reply, no auto-complete on normal reply, pre-upload auth check, fail-closed Storage offload & guest guard", () => {
  const ticketServer = read("lib/tickets/server.ts");
  assert.match(ticketServer, /STORAGE_OFFLOAD_MIN_CHARS = 0/);
  assert.match(ticketServer, /removeTicketStoragePathsBestEffort/);
  assert.match(ticketServer, /!storagePath\.includes\("\.\."\)/);
  assert.match(ticketServer, /precheckTicketExistsForUpload\(ticketId,\s*user\)/);
  assert.match(ticketServer, /if \(!target \|\| !isTicketOwnedByUser\(target, user\)\)/);
  assert.match(ticketServer, /enqueueTicketReplyEmailNotification/);
  assert.match(ticketServer, /email_delivery_jobs/);
  assert.match(ticketServer, /cleanupOrphanTicketStoragePaths/);
  assert.match(ticketServer, /const shouldComplete = input\.markCompleted === true/);

  const adminTickets = read("app/admin/tickets/page.tsx");
  assert.match(adminTickets, /发送回复不会自动结单/);
  assert.doesNotMatch(adminTickets, /已更新为「已处理」/);

  const tgRoute = read("app/api/webhooks/telegram/route.ts");
  assert.match(tgRoute, /\/close/);

  const userTickets = read("components/support/TicketsCenterClient.tsx");
  assert.match(userTickets, /isGuestAuthUser/);
  assert.match(userTickets, /response\.status === 401 \|\| response\.status === 403/);
});

test("A6 cleanup removes dead pages, orphan APIs, retired liuhaoyi ops/watchers, duplicate simcardhome timer & category product editor while keeping active dependencies", () => {
  for (const deleted of [
    "app/admin/privacy-requests/[requestId]/page.tsx",
    "app/admin/system/compensations/page.tsx",
    "app/api/admin/system/compensations/route.ts",
    "app/admin/system/consistency/page.tsx",
    "app/admin/system/production-readiness/page.tsx",
    "app/admin/reports/page.tsx",
    "app/admin/settings/announcements/page.tsx",
    "app/api/admin/system/production-readiness/route.ts",
    "app/api/admin/system/performance/route.ts",
    "app/api/admin/system/project-status/route.ts",
    "app/api/internal/payments/liuhaoyi-alipay-recharge-recovery/route.ts",
    "app/api/internal/payments/liuhaoyi-wechat-recharge-recovery/route.ts",
    "app/api/internal/payments/reconcile/route.ts",
    "lib/payments/liuhaoyi-alipay-watcher.mjs",
    "lib/payments/liuhaoyi-wechat-watcher.mjs",
    "ops/systemd/jianlian-liuhaoyi-recovery.timer",
    "ops/systemd/jianlian-liuhaoyi-wechat-recovery.timer",
    "ops/systemd/jianlian-simcardhome-stock-monitor.timer",
  ]) {
    assert.equal(exists(deleted), false, `${deleted} should be deleted`);
  }

  // Historical liuhaoyi lookup/core modules & unified audit script dependency MUST remain intact
  for (const retained of [
    "lib/payments/liuhaoyi-limits.mjs",
    "lib/payments/liuhaoyi-recovery-policy.mjs",
    "lib/payments/providers/liuhaoyi.ts",
    "lib/payments/reconciliation-service.ts",
    "scripts/ops/monitor-simcardhome-stock.mjs",
    "ops/systemd/jianlian-telegram-scheduled.timer",
    "ops/systemd/jianlian-data-consistency.timer",
  ]) {
    assert.equal(exists(retained), true, `${retained} must exist`);
  }

  const categories = read("app/admin/categories/page.tsx");
  assert.doesNotMatch(categories, /AdminProductSkuManager|AdminSupplierBindingSheet|function ProductDialog/);
  assert.match(categories, /function CategoryDialog/);
  assert.match(categories, /reorderCategories/);
  assert.match(categories, /前往商品管理/);

  const nav = read("components/admin/admin-navigation.ts");
  assert.doesNotMatch(nav, /\/admin\/system\/compensations/);
  assert.match(nav, /退款台账/);

  const finance = read("app/admin/finance/page.tsx");
  assert.doesNotMatch(finance, /eco-transfers/);

  const settings = read("app/admin/settings/page.tsx");
  assert.doesNotMatch(settings, /admin_permissions/);

  const trace = read("lib/monitoring/trace-service.ts");
  assert.doesNotMatch(trace, /payment_events|order_events|inventory_events/);

  const privacy = read("app/admin/privacy-requests/page.tsx");
  assert.doesNotMatch(privacy, /JSON\.stringify\(drawerDetail/);
});
