import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import ts from "typescript";

function compile(name) {
  const js = ts.transpileModule(readFileSync("lib/tickets/" + name + ".ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Function("exports", "require", js);
}
const policy = {};
compile("types")(policy);
const server = compile("server");

const day = 86_400_000;
const now = Date.parse("2026-12-12T00:00:00Z");
const ago = days => new Date(now - days * day).toISOString();
const old = { id: "old", userId: "u", type: "other", channel: "ticket", status: "processing",
  createdAt: ago(300), updatedAt: ago(300), messages: [] };
const chat = { ...old, channel: "live_chat", updatedAt: ago(0), messages: [
  { id: "user", sender: "user", createdAt: "2026-12-05 08:00:00", readAt: ago(0) },
  { id: "msg-ack-1", sender: "support", createdAt: ago(0) },
] };

test("only general live chat expires at seven days since the last real message", () => {
  const keep = ticket => policy.isTicketWithinRetention(ticket, now);
  assert.equal(keep(chat), false);
  assert.equal(policy.isTicketWithinRetention(chat, now - 1), true);
  assert.equal(keep({ ...chat, status: "completed", resolvedAt: ago(0) }), false);
  assert.equal(keep({ ...chat, messages: [{ id: "reply", sender: "support", createdAt: ago(1) }, ...chat.messages] }), true);
  assert.equal(keep({ ...chat, messages: [{ id: "bad", createdAt: "invalid" }] }), true);
  for (const record of [old, { ...chat, channel: "ticket" }, { ...chat, type: "order" },
    { ...chat, orderNo: "JL123" }, { ...old, channel: undefined }]) assert.equal(keep(record), true);
});

test("resolved tickets expire at 90 days, independent of subsequent metadata changes", () => {
  const resolved = { ...old, status: "completed", resolvedAt: ago(90), updatedAt: ago(0) };
  assert.equal(policy.isTicketWithinRetention(resolved, now - 1), true);
  assert.equal(policy.isTicketWithinRetention(resolved, now), false);
  assert.equal(policy.isTicketWithinRetention({ ...resolved, resolvedAt: undefined }, now), true);
  assert.equal(policy.isTicketWithinRetention({ ...resolved, status: "processing" }, now), true);
  assert.equal(policy.normalizeTicketStatus("replied"), "processing");
});

// Only simulate the private site_settings reads and compare-and-swap writes used by tickets.
function store(rows) {
  const state = { rows, version: ago(0), writes: 0, summaries: 0 };
  const db = { from(table) {
    assert.equal(table, "site_settings");
    const filters = {};
    let update;
    return {
      select() { return this; },
      eq(k, v) { filters[k] = v; return this; },
      update(row) { update = row; return this; },
      async maybeSingle() {
        if (state.error) return { error: state.error };
        if (filters.setting_key === "support_tickets_counts_v1") return { data: { setting_value: state.summary } };
        assert.equal(filters.setting_key, "support_tickets_store_v1");
        if (update) {
          state.beforeWrite?.();
          if (filters.updated_at !== state.version) return { data: null };
          state.writes++;
          state.rows = structuredClone(update.setting_value);
          state.version = new Date(Date.parse(state.version) + 1).toISOString();
        }
        return { data: { setting_value: state.rows, updated_at: state.version } };
      },
      async upsert(row) {
        assert.equal(row.setting_key, "support_tickets_counts_v1");
        state.summaries++;
        state.summary = row.setting_value;
      },
    };
  }};
  const api = {};
  server(api, name => ({
    crypto: { randomUUID },
    "@/lib/tickets/types": policy,
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => db },
  })[name]);
  return { api, state };
}

test("admin reply keeps ticket status unchanged unless explicitly completed, reopening clears resolvedAt", async () => {
  const { api, state } = store([{ ...old, status: "processing", isFlagged: true }]);
  const input = { ticketId: old.id, content: "Checking" };
  const { ticket } = await api.adminReplyServerTicket("admin", input);
  assert.equal(ticket.status, "processing");
  assert.equal(ticket.hasUnreadReply, true);
  assert.equal(ticket.isFlagged, true);
  assert.equal(ticket.resolvedAt, undefined);
  const toggle = status => api.adminUpdateServerTicket("admin", { ticketId: old.id, status });
  await api.adminUpdateServerTicket("admin", { ticketId: old.id, isFlagged: false });
  assert.equal(state.rows[0].isFlagged, false);
  await toggle("completed");
  assert.equal(state.rows[0].status, "completed");
  assert.ok(state.rows[0].resolvedAt);
  const firstResolvedAt = state.rows[0].resolvedAt;
  await api.adminReplyServerTicket("", input);
  assert.equal(state.rows[0].status, "completed");
  assert.equal(state.rows[0].resolvedAt, firstResolvedAt);
  assert.equal(state.rows[0].isFlagged, false);
  await toggle("processing");
  assert.equal(state.rows[0].status, "processing");
  assert.equal(state.rows[0].resolvedAt, undefined);
  await toggle("completed");
  assert.ok(state.rows[0].resolvedAt);
  await api.appendUserServerTicketReply({ id: "u" }, input);
  assert.equal(state.rows[0].status, "processing");
  assert.equal(state.rows[0].resolvedAt, undefined);
});

test("read-only badge queries never write, normal polls persist expiration without a 500-row cap", async () => {
  const open = Array.from({ length: 505 }, (_, i) => ({ ...old, id: String(i) }));
  const { api, state } = store([...open, { ...chat, messages: [] }, { ...old, id: "done", status: "completed", resolvedAt: ago(300) }]);
  const badge = () => api.getAdminTicketCountsFast({ readOnly: true });
  assert.equal((await badge()).processing, 505);
  assert.equal(state.summaries + state.writes, 0);
  state.error = { message: "offline" };
  await assert.rejects(badge, /READ_TICKETS_FAILED/);
  state.error = null;
  assert.equal((await api.listUserServerTickets({ id: "u" })).tickets.length, 505);
  assert.equal(state.rows.length, 505);
  assert.equal((await badge()).total, 505);
  assert.equal(state.writes, 1);
  assert.equal(state.summaries, 1);
});

test("legacy titles and automatic completion cannot authorize cleanup", async () => {
  const { api, state } = store([
    { ...old, channel: undefined, title: "在线咨询 · user supplied" },
    { ...old, id: "auto", status: "completed" },
  ]);
  const { tickets } = await api.listAdminServerTickets();
  assert.equal(tickets.length, 2);
  assert.equal(state.writes, 0);
  const result = await api.adminUpdateServerTicket("admin", { ticketId: "auto", isFlagged: true });
  assert.equal(result.ticket.resolvedAt, undefined);
  assert.equal(state.rows.length, 2);
});

test("a concurrent incoming message wins over cleanup on a stale snapshot", async () => {
  const { api, state } = store([{ ...chat, messages: [] }]);
  state.beforeWrite = () => {
    state.beforeWrite = undefined;
    state.version = new Date(now + 1).toISOString();
    state.rows[0].messages = [{ id: "new", sender: "user", createdAt: new Date().toISOString() }];
  };
  const { tickets } = await api.listAdminServerTickets();
  assert.equal(tickets[0].messages[0].id, "new");
  assert.equal(state.rows[0].messages[0].id, "new");
});

test("support UI and Telegram report handled status and retention notices", () => {
  assert.equal(policy.TICKET_STATUSES.find((s) => s.value === "completed")?.label, "已处理");
  assert.match(readFileSync("app/admin/tickets/page.tsx", "utf8"), /发送回复不会自动结单/);
  assert.match(readFileSync("app/api/webhooks/telegram/route.ts", "utf8"), /已处理/);
  for (const file of ["components/support/TicketsCenterClient.tsx", "app/privacy/page.tsx"]) {
    assert.match(readFileSync(file, "utf8"), /TICKET_RETENTION_NOTICE/);
  }
  assert.ok(readFileSync("lib/i18n/dictionaries/core-ui.ts", "utf8").includes(policy.TICKET_RETENTION_NOTICE));
});
